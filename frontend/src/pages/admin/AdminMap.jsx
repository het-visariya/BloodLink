import React, { useCallback, useEffect, useMemo, useState } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLSelect from "@/components/ui/BLSelect";
import BLSkeleton from "@/components/ui/BLSkeleton";
import ErrorState from "@/components/ui/ErrorState";
import MapView from "@/components/domain/MapView";
import { getMapPins, listBags, listAdminUsers } from "@/services/api";
import { BAG_STATUS, CITIES, classifyStock, isExpiringSoon } from "@/lib/constants";
import { formatRelative } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export default function AdminMap() {
  const [status, setStatus] = useState("loading");
  const [city, setCity] = useState("");
  const [pins, setPins] = useState([]);
  const [banks, setBanks] = useState([]);
  const [bags, setBags] = useState([]);
  const [selected, setSelected] = useState(null);
  const [tab, setTab] = useState("expiring"); // expiring | shortages

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const [allPins, bankUsers] = await Promise.all([
        getMapPins(),
        listAdminUsers({ role: "bank" }),
      ]);
      // Load bags for all banks (admin view).
      const allBags = [];
      for (const b of allPins) {
        try {
          const list = await listBags(b.id);
          allBags.push(...list);
        } catch {
          // ignore
        }
      }
      setPins(allPins);
      setBanks(bankUsers);
      setBags(allBags);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filteredPins = useMemo(() => {
    // We need bank.city — admin pins come from state.banks which have city.
    // We get city via getMapPins (label is name). Keep a bridge via cross-ref.
    if (!city) return pins;
    // The pin.id maps to state.banks[].id; bags also carry bankId.
    // Build an id->city map from bank users (role=bank -> bankId holds mapping).
    const idToCity = new Map();
    for (const u of banks) {
      if (u.bankId) idToCity.set(u.bankId, u.city);
    }
    // Fallback: keep all pins when the map has no entry.
    return pins.filter((p) => !idToCity.has(p.id) || idToCity.get(p.id) === city);
  }, [pins, banks, city]);

  const expiring = useMemo(() => {
    return bags
      .filter((b) => b.status === BAG_STATUS.AVAILABLE && isExpiringSoon(b.expiresOn))
      .sort((a, b) => new Date(a.expiresOn) - new Date(b.expiresOn))
      .slice(0, 20);
  }, [bags]);

  const shortages = useMemo(() => {
    // For each (bankId, bloodGroup), count available units; mark 'shortage' when <= 2.
    const counts = new Map();
    for (const b of bags) {
      if (b.status !== BAG_STATUS.AVAILABLE) continue;
      const key = `${b.bankId}|${b.bloodGroup}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const out = [];
    for (const [key, n] of counts.entries()) {
      if (classifyStock(n) === "shortage") {
        const [bankId, group] = key.split("|");
        out.push({ bankId, group, units: n });
      }
    }
    return out.sort((a, b) => a.units - b.units).slice(0, 20);
  }, [bags]);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
              Supply and demand map
            </h1>
            <div className="w-full sm:w-64">
              <BLSelect
                label="City"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="All Maharashtra"
                options={CITIES}
                data-testid="admin-map-city"
              />
            </div>
          </div>

          {status === "loading" ? (
            <BLSkeleton className="mt-6 h-[480px] w-full rounded-[12px]" />
          ) : status === "error" ? (
            <BLCard className="mt-6">
              <ErrorState message="We could not load the map." onRetry={load} />
            </BLCard>
          ) : (
            <div className="mt-6 grid grid-cols-1 lg:grid-cols-5 gap-4">
              <div className="lg:col-span-3">
                <MapView
                  pins={filteredPins}
                  selectedId={selected}
                  onPinClick={setSelected}
                  height={560}
                />
              </div>
              <aside className="lg:col-span-2">
                <div
                  role="tablist"
                  className="inline-flex p-1 rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-surface)]"
                >
                  {[
                    { v: "expiring", l: "Expiring soon" },
                    { v: "shortages", l: "Active shortages" },
                  ].map((t) => (
                    <button
                      key={t.v}
                      role="tab"
                      aria-selected={tab === t.v}
                      onClick={() => setTab(t.v)}
                      className={cn(
                        "h-9 px-3 rounded-[8px] text-sm bl-transition",
                        tab === t.v
                          ? "bg-[var(--bl-primary)] text-white"
                          : "text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)]",
                      )}
                      data-testid={`admin-map-tab-${t.v}`}
                    >
                      {t.l}
                    </button>
                  ))}
                </div>
                <div className="mt-3 max-h-[480px] overflow-auto flex flex-col gap-2">
                  {tab === "expiring"
                    ? expiring.map((b) => {
                        const pin = pins.find((p) => p.id === b.bankId);
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setSelected(b.bankId)}
                            className={cn(
                              "text-left p-3 rounded-[10px] border bl-transition",
                              selected === b.bankId
                                ? "border-[var(--bl-primary)] bg-[var(--bl-rose-tint)]"
                                : "border-[var(--bl-border)] hover:bg-[var(--bl-rose-tint)]",
                            )}
                          >
                            <div className="text-sm font-medium">{pin?.label || b.bankId}</div>
                            <div className="text-[13px] text-[var(--bl-text-secondary)]">
                              Bag {b.id.slice(-6).toUpperCase()} · {b.bloodGroup}{" "}
                              · expires {formatRelative(b.expiresOn)}
                            </div>
                          </button>
                        );
                      })
                    : shortages.map((s) => {
                        const pin = pins.find((p) => p.id === s.bankId);
                        return (
                          <button
                            key={`${s.bankId}-${s.group}`}
                            type="button"
                            onClick={() => setSelected(s.bankId)}
                            className={cn(
                              "text-left p-3 rounded-[10px] border bl-transition",
                              selected === s.bankId
                                ? "border-[var(--bl-primary)] bg-[var(--bl-rose-tint)]"
                                : "border-[var(--bl-border)] hover:bg-[var(--bl-rose-tint)]",
                            )}
                          >
                            <div className="text-sm font-medium">{pin?.label || s.bankId}</div>
                            <div className="text-[13px] text-[var(--bl-text-secondary)]">
                              {s.group} · {s.units} units
                            </div>
                          </button>
                        );
                      })}
                  {(tab === "expiring" ? expiring : shortages).length === 0 ? (
                    <p className="text-sm text-[var(--bl-text-secondary)] p-3">
                      Nothing to show.
                    </p>
                  ) : null}
                </div>
              </aside>
            </div>
          )}
        </PageContainer>
      </main>
      <Footer />
    </div>
  );
}
