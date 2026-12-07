#!/usr/bin/env python3
"""
Filter the Government of India Blood Bank Directory down to Maharashtra and
pick a small, clean showcase set for BloodLink.

USAGE
    python filter_maharashtra_banks.py path/to/blood_bank_directory.csv [--out out_dir]

INPUT
    The CSV downloaded from data.gov.in / AIKosh ("Blood Bank Directory").
    Column names differ between releases, so columns are detected by keyword
    (name, state, district, city, address, pincode, phone, category, lat, lng...).

OUTPUT (in --out, default ./out)
    maharashtra_banks_all.csv        every Maharashtra bank, cleaned
    maharashtra_banks_showcase.json  the chosen demo banks (schema used by BloodLink)
    needs_geocoding.csv              Maharashtra banks without valid coordinates
    filter_report.txt                counts, what was dropped and why

Nothing here calls the network. Attribute the source on a slide:
"Blood Bank Directory, Government of India (data.gov.in), Government Open Data License - India".
"""
import argparse, json, os, re, sys
import pandas as pd

# ----- configuration you may edit -------------------------------------------------
# Showcase quota: (app city label) -> (how many banks, district/city keywords that belong to it)
SHOWCASE = {
    "Mumbai": (6, ["mumbai", "thane", "navi mumbai", "kalyan", "dombivli", "vashi", "bhiwandi", "palghar"]),
    "Pune": (4, ["pune", "pimpri", "chinchwad"]),
    "Nagpur": (4, ["nagpur"]),
    "Nashik": (3, ["nashik", "nasik"]),
    "Chhatrapati Sambhajinagar": (3, ["aurangabad", "sambhajinagar", "chhatrapati"]),
}
MH_LAT = (15.6, 22.1)     # Maharashtra bounding box (generous)
MH_LNG = (72.6, 80.9)
DISTRICT_ALIASES = {      # old and new names, so joins with the district summary work
    "aurangabad": "Chhatrapati Sambhajinagar", "chhatrapati sambhajinagar": "Chhatrapati Sambhajinagar",
    "osmanabad": "Dharashiv", "dharashiv": "Dharashiv",
    "mumbai city": "Mumbai", "mumbai suburban": "Mumbai", "mumbai (suburban)": "Mumbai",
    "greater mumbai": "Mumbai", "bombay": "Mumbai",
}
# -----------------------------------------------------------------------------------


def find_col(cols, *keywords, exclude=()):
    """First column whose lowercase name contains every keyword and none of the excluded ones."""
    for c in cols:
        lc = re.sub(r"[^a-z0-9 ]", " ", str(c).lower())
        if all(k in lc for k in keywords) and not any(x in lc for x in exclude):
            return c
    return None


def clean_text(v):
    if pd.isna(v):
        return ""
    return re.sub(r"\s+", " ", str(v)).strip()


def to_float(v):
    try:
        f = float(str(v).strip().replace(",", ""))
        return f
    except Exception:
        return None


def clean_phone(*vals):
    """First usable phone number, kept as written (landlines keep their STD code)."""
    for v in vals:
        s = clean_text(v)
        if len(re.sub(r"\D", "", s)) >= 8:
            return s[:40]
    return ""


def category_to_type(cat, name):
    t = f"{cat} {name}".lower()
    if any(k in t for k in ["red cross", "charit", "trust", "mission", "sanstha", "foundation"]):
        return "Charitable"
    if any(k in t for k in ["govt", "government", "civil hospital", "district hospital", "medical college",
                            "municipal", "corporation", "esi", "railway", "army", "military", "sassoon", "j.j", "kem"]):
        return "Govt"
    if "private" in t:
        return "Private"
    return "Private"


def norm_district(d):
    s = clean_text(d)
    return DISTRICT_ALIASES.get(s.lower(), s.title())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("--out", default="out")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    # robust read: try utf-8-sig, fall back to latin-1
    for enc in ("utf-8-sig", "latin-1"):
        try:
            raw = pd.read_csv(a.csv, dtype=str, encoding=enc, low_memory=False)
            break
        except UnicodeDecodeError:
            continue
    cols = list(raw.columns)
    C = {
        "name": find_col(cols, "blood", "bank", "name") or find_col(cols, "name", exclude=("nodal", "officer", "contact")),
        "state": find_col(cols, "state"),
        "district": find_col(cols, "district"),
        "city": find_col(cols, "city") or find_col(cols, "town") or find_col(cols, "locality"),
        "address": find_col(cols, "address"),
        "pin": find_col(cols, "pin"),
        "phone": find_col(cols, "contact", exclude=("nodal", "officer", "email")) or find_col(cols, "phone", exclude=("nodal",)),
        "mobile": find_col(cols, "mobile", exclude=("nodal", "officer")),
        "helpline": find_col(cols, "helpline"),
        "category": find_col(cols, "category") or find_col(cols, "type"),
        "component": find_col(cols, "component"),
        "apheresis": find_col(cols, "apheresis"),
        "license": find_col(cols, "licen", exclude=("date", "renew", "obtain")),
        "lat": find_col(cols, "lat"),
        "lng": find_col(cols, "long") or find_col(cols, "lng"),
        "email": find_col(cols, "email", exclude=("nodal", "officer")),
    }
    rep = [f"Input rows: {len(raw)}", f"Detected columns: {json.dumps(C, indent=1)}"]
    if not C["name"] or not C["state"]:
        sys.exit("Could not detect the blood bank NAME and STATE columns. Columns found:\n" + "\n".join(map(str, cols)))

    df = pd.DataFrame({
        "name": raw[C["name"]].map(clean_text),
        "state": raw[C["state"]].map(clean_text),
        "district": raw[C["district"]].map(norm_district) if C["district"] else "",
        "city": raw[C["city"]].map(clean_text) if C["city"] else "",
        "address": raw[C["address"]].map(clean_text) if C["address"] else "",
        "pincode": raw[C["pin"]].map(lambda v: re.sub(r"\D", "", clean_text(v))[:6]) if C["pin"] else "",
        "category_raw": raw[C["category"]].map(clean_text) if C["category"] else "",
        "components_raw": raw[C["component"]].map(clean_text) if C["component"] else "",
        "apheresis": raw[C["apheresis"]].map(clean_text) if C["apheresis"] else "",
        "license": raw[C["license"]].map(clean_text) if C["license"] else "",
        "email": raw[C["email"]].map(clean_text) if C["email"] else "",
    })
    df["phone"] = [clean_phone(*[(raw[C[k]].iloc[i] if C[k] else "") for k in ("phone", "mobile", "helpline")])
                   for i in range(len(raw))]
    df["latitude"] = raw[C["lat"]].map(to_float) if C["lat"] else None
    df["longitude"] = raw[C["lng"]].map(to_float) if C["lng"] else None

    # 1. Maharashtra only
    is_mh = df.state.str.lower().str.contains("maharashtra")
    rep.append(f"Maharashtra rows: {int(is_mh.sum())} of {len(df)} (others dropped)")
    df = df[is_mh].copy()

    # 2. drop empty names and duplicates
    n0 = len(df)
    df = df[df.name != ""]
    norm = lambda col: df[col].str.lower().str.replace(r"[^a-z0-9]", "", regex=True)
    df["dupkey"] = norm("name") + "|" + norm("district") + "|" + norm("city")
    df = df.drop_duplicates("dupkey").drop(columns="dupkey")
    rep.append(f"Dropped {n0 - len(df)} empty/duplicate rows (same name + district + city)")

    # 3. classify
    df["type"] = [category_to_type(c, n) for c, n in zip(df.category_raw, df.name)]

    # 4. coordinates: valid only if inside Maharashtra bounds and not zero
    def valid(r):
        la, lo = r.latitude, r.longitude
        return la is not None and lo is not None and pd.notna(la) and pd.notna(lo) \
            and MH_LAT[0] <= la <= MH_LAT[1] and MH_LNG[0] <= lo <= MH_LNG[1]
    # swapped lat/lng is a common data-entry error: repair when the swap lands inside the box
    def repair(r):
        la, lo = r.latitude, r.longitude
        if la is not None and lo is not None and pd.notna(la) and pd.notna(lo):
            if not (MH_LAT[0] <= la <= MH_LAT[1]) and MH_LAT[0] <= lo <= MH_LAT[1] and MH_LNG[0] <= la <= MH_LNG[1]:
                return pd.Series({"latitude": lo, "longitude": la, "coord_fix": "swapped"})
        return pd.Series({"latitude": la, "longitude": lo, "coord_fix": ""})
    fixed = df.apply(repair, axis=1)
    df[["latitude", "longitude", "coord_fix"]] = fixed
    df["coords_valid"] = df.apply(valid, axis=1)
    rep.append(f"Valid coordinates: {int(df.coords_valid.sum())}; need geocoding: {int((~df.coords_valid).sum())}; "
               f"swapped lat/lng repaired: {int((df.coord_fix == 'swapped').sum())}")
    df.loc[~df.coords_valid, ["latitude", "longitude"]] = None

    # 5. app city label (for the 5 showcase cities)
    def app_city(r):
        hay = f"{r.district} {r.city} {r.address}".lower()
        for label, (_, kws) in SHOWCASE.items():
            if any(k in hay for k in kws):
                return label
        return ""
    df["app_city"] = df.apply(app_city, axis=1)

    # 6. helpful flags
    df["has_components"] = df.components_raw.str.len() > 0
    df["has_phone"] = df.phone.str.len() > 0
    df["has_license"] = df.license.str.len() > 0
    df["id"] = ["MHBB-" + str(i + 1).zfill(4) for i in range(len(df))]
    df["source"] = "Blood Bank Directory, Government of India (data.gov.in)"

    out_cols = ["id", "name", "type", "category_raw", "state", "district", "city", "app_city", "address", "pincode",
                "phone", "email", "license", "components_raw", "apheresis", "latitude", "longitude",
                "coords_valid", "coord_fix", "has_components", "has_phone", "has_license", "source"]
    df = df.sort_values(["district", "name"])
    df[out_cols].to_csv(os.path.join(a.out, "maharashtra_banks_all.csv"), index=False)
    df[~df.coords_valid][out_cols].to_csv(os.path.join(a.out, "needs_geocoding.csv"), index=False)

    # 7. showcase selection (deterministic): per city prefer valid coords, phone, components, license,
    #    then a Govt / Charitable / Private mix, then alphabetical.
    chosen = []
    for label, (quota, _) in SHOWCASE.items():
        pool = df[(df.app_city == label) & df.coords_valid].copy()
        pool["score"] = pool.has_phone.astype(int) + pool.has_components.astype(int) + pool.has_license.astype(int)
        pool = pool.sort_values(["score", "name"], ascending=[False, True])
        picked, seen_types = [], {}
        for _, r in pool.iterrows():           # first pass: one of each type
            if r.type not in seen_types and len(picked) < quota:
                picked.append(r); seen_types[r.type] = 1
        for _, r in pool.iterrows():           # second pass: fill remaining slots
            if len(picked) >= quota:
                break
            if r.id not in [p.id for p in picked]:
                picked.append(r)
        if len(picked) < quota:
            rep.append(f"WARNING {label}: only {len(picked)} of {quota} banks with valid coordinates "
                       f"(geocode the rows in needs_geocoding.csv to add more)")
        chosen += picked

    showcase = [{
        "key": r.id, "name": r["name"], "type": r.type, "city": r.app_city, "district": r.district,
        "address": r.address, "pincode": r.pincode, "contactPhone": r.phone,
        "latitude": float(r.latitude), "longitude": float(r.longitude),
        "license": r.license, "componentsListed": r.components_raw,
        "source": r.source,
    } for r in chosen]
    json.dump(showcase, open(os.path.join(a.out, "maharashtra_banks_showcase.json"), "w"), indent=1, ensure_ascii=False)

    rep.append(f"Showcase banks chosen: {len(showcase)}")
    rep.append("By city: " + json.dumps(pd.Series([s['city'] for s in showcase]).value_counts().to_dict()))
    rep.append("By type: " + json.dumps(pd.Series([s['type'] for s in showcase]).value_counts().to_dict()))
    rep.append("Maharashtra banks by district (top 15): " + json.dumps(df.district.value_counts().head(15).to_dict()))
    open(os.path.join(a.out, "filter_report.txt"), "w").write("\n".join(rep))
    print("\n".join(rep))


if __name__ == "__main__":
    main()
