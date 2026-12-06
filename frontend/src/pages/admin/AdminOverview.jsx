import React, { useCallback, useEffect, useState } from "react";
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

export default function AdminOverview() {
  const [status, setStatus] = useState("loading");
  const [data, setData] = useState(null);
  const [city, setCity] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const d = await getAdminOverviewV2({ city: city || undefined });
      setData(d);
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
