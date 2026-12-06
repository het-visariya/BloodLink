import os, subprocess, time, json, requests

BASE = os.environ.get("BL_URL", "http://localhost:8001") + "/api"
PW = "demo1234"
results = []

def check(name, cond, info=""):
    results.append((name, bool(cond), info))
    print(("PASS " if cond else "FAIL ") + name, info if not cond else "")

def login(email, role):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": PW, "role": role})
    assert r.status_code == 200, r.text
    d = r.json()
    return {"Authorization": f"Bearer {d['token']}"}, d["user"]

def mongo(js):
    out = subprocess.run(["mongosh", "--quiet", "mongodb://localhost:27017/bloodlink", "--eval", js],
                         capture_output=True, text=True)
    return out.stdout + out.stderr

def create(h, **kw):
    body = {"bloodGroup": "A+", "component": "RED_CELLS", "units": 1, "urgency": "Standard"}
    body.update(kw)
    r = requests.post(f"{BASE}/requests", json=body, headers=h)
    assert r.status_code == 200, r.text
    return r.json()

# admin reset
ah, _ = login("admin@demo.bloodlink", "admin")
r = requests.post(f"{BASE}/admin/reset-demo-data", headers=ah)
check("admin reset", r.status_code == 200, r.text)

hh, hu = login("hospital@demo.bloodlink", "hospital")
bh, bu = login("bank@demo.bloodlink", "bank")
dh, du = login("donor@demo.bloodlink", "donor")
created = []

# 1 Critical O- zero stock
r1 = create(hh, bloodGroup="O-", units=4, urgency="Critical")
created.append(r1["id"])
check("1 status REQUESTED", r1["status"] == "REQUESTED", r1["status"])
check("1 acceptDeadline set", bool(r1.get("acceptDeadline")))
check("1 escalated false, alerted empty", r1["escalatedToDonors"] is False and r1["alertedBankIds"] == [])
past = "2020-01-01T00:00:00+00:00"
print(mongo(f'db.requests.updateOne({{id:"{r1["id"]}"}},{{$set:{{acceptDeadline:"{past}"}}}})'))
time.sleep(16)
g = requests.get(f"{BASE}/requests/{r1['id']}", headers=hh).json()
check("1 auto-escalated by sweep", g["escalatedToDonors"] is True, json.dumps(g)[:300])
print("donorsNotifiedCount", g.get("donorsNotifiedCount"))

# 2 Standard A+ expiring pref
r2 = create(hh, bloodGroup="A+", units=3)
created.append(r2["id"])
m = requests.get(f"{BASE}/requests/{r2['id']}/matches?radiusKm=10&sortBy=best", headers=hh).json()
check("2 matches nonempty", len(m) > 0)
check("2 first has expiringUnits>0", m and m[0]["expiringUnits"] > 0, json.dumps([(x['bank']['name'], x['expiringUnits'], x['score']) for x in m]))
check("2 reason mentions expiring", m and "expiring" in m[0]["reason"].lower(), m[0]["reason"] if m else "")

# 3 full flow B+
r3 = create(hh, bloodGroup="B+", units=2)
created.append(r3["id"])
m3 = requests.get(f"{BASE}/requests/{r3['id']}/matches?radiusKm=10&sortBy=best", headers=hh).json()
bank_ids = [x["bank"]["id"] for x in m3]
print("bank user bankId", bu.get("bankId"), "matches banks", bank_ids)
# send to the bank user's bank so the demo bank can accept; also test first
first = m3[0]["bank"]["id"]
s = requests.post(f"{BASE}/requests/{r3['id']}/send-to-bank", json={"bankId": first}, headers=hh)
check("3 send-to-first-bank", s.status_code == 200 and s.json()["status"] == "MATCHED_NOTIFIED", s.text[:200])
a = requests.post(f"{BASE}/requests/{r3['id']}/accept", headers=bh)
print("accept by demo bank:", a.status_code, a.text[:200])
if first != bu.get("bankId"):
    # re-send to demo bank (status MATCHED_NOTIFIED allowed)
    s = requests.post(f"{BASE}/requests/{r3['id']}/send-to-bank", json={"bankId": bu["bankId"]}, headers=hh)
    a = requests.post(f"{BASE}/requests/{r3['id']}/accept", headers=bh)
check("3 bank accept", a.status_code == 200 and a.json()["request"]["status"] == "ACCEPTED_RESERVED", a.text[:200])
# fulfil before dispatch -> 409
f0 = requests.post(f"{BASE}/requests/{r3['id']}/fulfil", headers=hh)
check("8 fulfil on non-DISPATCHED 409", f0.status_code == 409, str(f0.status_code))
d = requests.post(f"{BASE}/requests/{r3['id']}/dispatch", headers=bh)
check("3 dispatch", d.status_code == 200 and d.json()["status"] == "DISPATCHED", d.text[:200])
# different hospital -> 404
reg = requests.post(f"{BASE}/auth/register", json={
    "email": f"test_hosp_{int(time.time())}@demo.bloodlink", "password": PW, "role": "hospital",
    "name": "TEST_Hospital", "city": "Mumbai"})
print("register other hospital", reg.status_code)
# unverified hospital gets no token; login still works (login doesn't check verified)
other_email = reg.json()["user"]["email"]
oh, ou = login(other_email, "hospital")
f1 = requests.post(f"{BASE}/requests/{r3['id']}/fulfil", headers=oh)
check("8 fulfil other hospital 404", f1.status_code == 404, str(f1.status_code))
f2 = requests.post(f"{BASE}/requests/{r3['id']}/fulfil", headers=hh)
j = f2.json() if f2.status_code == 200 else {}
check("3 fulfil -> FULFILLED", f2.status_code == 200 and j.get("status") == "FULFILLED", f2.text[:200])
hist = [x["status"] for x in j.get("statusHistory", [])]
check("3 timeline", hist == ["REQUESTED", "MATCHED_NOTIFIED", "ACCEPTED_RESERVED", "DISPATCHED", "FULFILLED"], str(hist))
f3 = requests.post(f"{BASE}/requests/{r3['id']}/fulfil", headers=hh)
check("8 fulfil again 409", f3.status_code == 409)

# 4 manual escalation
r4 = create(hh, bloodGroup="O+", units=1)
created.append(r4["id"])
e1 = requests.post(f"{BASE}/requests/{r4['id']}/escalate-to-donors", headers=hh)
print("escalate", e1.text)
check("4 escalate first", e1.status_code == 200 and e1.json()["alreadyEscalated"] is False and "donorsNotified" in e1.json())
check("4 donorsNotified >=1 (demo donor O+)", e1.json().get("donorsNotified", 0) >= 1, e1.text)
e2 = requests.post(f"{BASE}/requests/{r4['id']}/escalate-to-donors", headers=hh)
check("4 escalate second alreadyEscalated", e2.status_code == 200 and e2.json()["alreadyEscalated"] is True)
chk = requests.get(f"{BASE}/requests/{r4['id']}", headers=hh).json()
check("4 donorsNotifiedCount stored", chk["donorsNotifiedCount"] == e1.json()["donorsNotified"] and chk["escalatedToDonors"])

# 5 donor nearby
nb = requests.get(f"{BASE}/donors/{du['id']}/nearby", headers=dh)
check("5 nearby 200", nb.status_code == 200, nb.text[:200])
nbl = nb.json() if nb.status_code==200 else []
ids = [x["id"] for x in nbl]
print("nearby ids", ids)
check("5 all escalated", all(x["escalatedToDonors"] for x in nbl))
check("5 includes escalated O+ req", r4["id"] in ids)
check("5 excludes non-escalated A+", r2["id"] not in ids)
# Compatibility: O+ donor can't give to A- ... create escalated incompatible AB-? O+ donor not compatible with O-(req O-: compat [] -> donor O+ != O-) 
check("5 O- (escalated) not shown to O+ donor", r1["id"] not in ids)
check("5 hospitalId scrubbed", all(x["hospitalId"] is None for x in nbl))

# 6 donor accept
ac = requests.post(f"{BASE}/donors/{du['id']}/accept/{r4['id']}", headers=dh)
check("6 accept 200 w/ hospital", ac.status_code == 200 and ac.json()["hospital"]["name"] and "address" in ac.json()["hospital"] and "phone" in ac.json()["hospital"], ac.text[:300])
print(ac.status_code, ac.text)
chk = requests.get(f"{BASE}/requests/{r4['id']}", headers=hh).json()
check("6 donorResponses has donor", any(x["donorId"] == du["id"] for x in chk["donorResponses"]))
ac2 = requests.post(f"{BASE}/donors/{du['id']}/accept/{r4['id']}", headers=dh)
check("6 duplicate -> 409", ac2.status_code == 409, f"{ac2.status_code} {ac2.text}")
hs = requests.get(f"{BASE}/donors/{du['id']}/history", headers=dh)
check("6 history has entry", hs.status_code == 200 and any(x["requestId"] == r4["id"] for x in hs.json()), hs.text[:300])
# non-escalated accept -> 403
ac3 = requests.post(f"{BASE}/donors/{du['id']}/accept/{r2['id']}", headers=dh)
check("6 accept non-escalated 403", ac3.status_code == 403, str(ac3.status_code))

# 7 Critical bank 403
r7 = create(hh, bloodGroup="O+", units=2, urgency="Critical")
created.append(r7["id"])
print("r7 status", r7["status"], "alerted", r7["alertedBankIds"], "demo bank", bu["bankId"])
if r7["alertedBankIds"]:
    if bu["bankId"] in r7["alertedBankIds"]:
        # Remove demo bank from alerted to test 403 path
        print("demo bank is alerted; using mongo to set alertedBankIds to another bank")
        other = [b for b in r7["alertedBankIds"] if b != bu["bankId"]]
        mongo(f'db.requests.updateOne({{id:"{r7["id"]}"}},{{$set:{{alertedBankIds:{json.dumps(other or ["bank_other"])}}}}})')
    a7 = requests.post(f"{BASE}/requests/{r7['id']}/accept", headers=bh)
    check("7 non-alerted bank -> 403", a7.status_code == 403, f"{a7.status_code} {a7.text}")
else:
    check("7 critical alerted banks", False, "no banks alerted")

# cleanup: cancel created active requests (can't delete via API); remove TEST user & reqs by id
for rid in created:
    mongo(f'db.requests.deleteOne({{id:"{rid}"}})')
mongo(f'db.users.deleteOne({{id:"{ou["id"]}"}}); db.pending_verifications.deleteMany({{userId:"{ou["id"]}"}})')
mongo(f'db.donations.deleteMany({{requestId:"{r4["id"]}"}})')

print("\n==== SUMMARY ====")
fails = [r for r in results if not r[1]]
print(f"{len(results)-len(fails)}/{len(results)} passed")
for f in fails: print("FAILED:", f)
