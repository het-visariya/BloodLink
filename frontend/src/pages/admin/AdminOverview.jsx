import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLBadge from "@/components/ui/BLBadge";
import BLSelect from "@/components/ui/BLSelect";
import BLSkeleton from "@/components/ui/BLSkeleton";
import ErrorState from "@/components/ui/ErrorState";
import { getAdminOverviewV2 } from "@/services/api";
import { CITIES, STATUS_LABELS } from "@/lib/constants";
import { formatRelative } from "@/lib/formatters";
import { SimulatedInventoryBadge, ProvenanceBadge } from "@/components/domain/ProvenanceBadge";
import { getDistrictStats } from "@/services/api";

export default function AdminOverview() {
  const [status, setStatus] = useState("loading");
  const [data, setData] = useState(null);
  const [city, setCity] = useState("");
  const [distStats, setDistStats] = useState([]);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const [d, ds] = await Promise.all([
        getAdminOverviewV2({ city: city || undefined }),
        getDistrictStats(),
      ]);
      setData(d);
      setDistStats(ds || []);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [city]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
            <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
              Admin overview
            </h1>
            <div className="w-full sm:w-64">
              <BLSelect
                label="City"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="All Maharashtra"
                options={CITIES}
                data-testid="admin-city"
              />
            </div>
          </div>

          <section className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {status === "loading" ? (
              [0, 1, 2, 3].map((i) => (
                <BLCard key={i}>
                  <BLSkeleton className="h-8 w-20 mb-2" />
                  <BLSkeleton className="h-4 w-28" />
                </BLCard>
              ))
            ) : status === "error" ? (
              <div className="col-span-full">
                <BLCard>
                  <ErrorState message="We could not load the overview." onRetry={load} />
                </BLCard>
              </div>
            ) : (
              <>
                <Stat label="Registered banks" value={data.banks} />
                <Stat label="Registered hospitals" value={data.hospitals} />
                <Stat label="Active requests" value={data.activeRequests} />
                <Stat
                  label="Units expiring soon"
                  value={
                    <span style={{ color: "var(--bl-urgent-fg)" }}>
                      {data.expiringSoon}
                    </span>
                  }
                  extra={<BLBadge variant="expiring">Expiring</BLBadge>}
                />
              </>
            )}
          </section>

          {status === "ok" ? (
            <>
              <DistrictStatsCard city={city} distStats={distStats} />
              <section className="mt-10">
              <h2 className="text-[20px] leading-7 font-medium mb-4">
                Recent activity
              </h2>
              {data.recentActivity.length === 0 ? (
                <BLCard>
                  <p className="text-sm text-[var(--bl-text-secondary)]">
                    No recent activity.
                  </p>
                </BLCard>
              ) : (
                <BLCard>
                  <ul className="flex flex-col gap-3">
                    {data.recentActivity.map((a, i) => (
                      <li
                        key={`${a.requestId}-${i}`}
                        className="flex items-start gap-3 pb-3 border-b border-[var(--bl-border)] last:border-b-0 last:pb-0"
                      >
                        <span
                          className="h-2 w-2 mt-2 rounded-full shrink-0"
                          style={{ backgroundColor: "var(--bl-teal)" }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-sm">
                            {a.bloodGroup} · {a.urgency} ·{" "}
                            {STATUS_LABELS[a.status] || a.status}{" "}
                            <span className="text-[var(--bl-text-secondary)]">
                              by {a.by}
                            </span>
                          </p>
                          <p className="text-[13px] text-[var(--bl-text-secondary)]">
                            {formatRelative(a.at)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </BLCard>
              )}
            </section>
            </>
          ) : null}
        </PageContainer>
      </main>
      <Footer />
    </div>
  );
}

function Stat({ label, value, extra }) {
  return (
    <BLCard>
      <div className="text-[28px] leading-9 font-medium">{value}</div>
      <div className="mt-1 flex items-center gap-2 text-[13px] text-[var(--bl-text-secondary)]">
        <span>{label}</span>
        {extra}
      </div>
    </BLCard>
  );
}

const DISTRICT_ALIASES = {
  "aurangabad": "Chhatrapati Sambhajinagar",
  "osmanabad": "Dharashiv",
};

function DistrictStatsCard({ city, distStats }) {
  if (!distStats || distStats.length === 0) return null;

  const matchCity = (d) => {
    if (!city) return true;
    const app = d.appCity || "";
    if (app.toLowerCase() === city.toLowerCase()) return true;
    const name = d.district || "";
    if (name.toLowerCase() === city.toLowerCase()) return true;
    const alias = DISTRICT_ALIASES[name.toLowerCase()];
    if (alias && alias.toLowerCase() === city.toLowerCase()) return true;
    return false;
  };

  const filtered = distStats.filter(matchCity);
  if (filtered.length === 0) return null;

  const totalCentres = filtered.reduce((s, d) => s + (d.totalCentres || 0), 0);
  const totalUnits = filtered.reduce((s, d) => s + (d.annualCollectionUnits || 0), 0);
  const totalVol = filtered.reduce((s, d) => s + (d.voluntaryUnitsPerYear || 0), 0);
  const volPct = totalUnits > 0 ? Math.round(totalVol / totalUnits * 100) : 0;

  const fmtNum = (n) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));

  return (
    <section className="mt-8" data-testid="district-stats-card">
      <h2 className="text-[20px] leading-7 font-medium mb-3 flex items-center gap-2">
        Maharashtra network
        <ProvenanceBadge provenance="historical_aggregate" />
      </h2>
      <BLCard>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="text-[28px] leading-9 font-medium">{Math.round(totalCentres)}</div>
            <div className="text-[13px] text-[var(--bl-text-secondary)]">
              {city || "All Maharashtra"} centres
            </div>
          </div>
          <div>
            <div className="text-[28px] leading-9 font-medium">{fmtNum(totalUnits)}</div>
            <div className="text-[13px] text-[var(--bl-text-secondary)]">Annual collection units</div>
          </div>
          <div>
            <div className="text-[28px] leading-9 font-medium">{volPct}%</div>
            <div className="text-[13px] text-[var(--bl-text-secondary)]">Voluntary donation</div>
          </div>
        </div>
        <p className="mt-4 text-[12px] text-[var(--bl-text-secondary)] italic">
          Historical aggregate. Not live inventory.{" "}
          <Link to="/about-data" className="underline">About data</Link>
        </p>
      </BLCard>
    </section>
  );
}
