import React, { useCallback, useEffect, useMemo, useState } from "react";
import { HeartHandshake, Phone, Map as MapIcon } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLSkeleton from "@/components/ui/BLSkeleton";
import BLModal from "@/components/ui/BLModal";
import BLSelect from "@/components/ui/BLSelect";
import EmptyState from "@/components/ui/EmptyState";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import {
  getDonorEligibility,
  listNearbyRequests,
  listDonorHistory,
  acceptDonation,
} from "@/services/api";
import { SimulatedInventoryBadge } from "@/components/domain/ProvenanceBadge";
import { CITIES, COMPONENTS, URGENCY } from "@/lib/constants";
import { formatDate, formatRelative, formatUnits } from "@/lib/formatters";

const URGENCY_VARIANT = {
  [URGENCY.CRITICAL]: "critical",
  [URGENCY.URGENT]: "urgent",
  [URGENCY.STANDARD]: "standard",
};

function maskPhone(phone) {
  if (!phone) return "—";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return phone;
  const last2 = digits.slice(-2);
  const first2 = digits.slice(0, 2);
  const stars = "X".repeat(Math.max(0, digits.length - 4));
  return `${first2}${stars}${last2}`;
}

export default function DonorHome() {
  const { user } = useAuth();
  const toast = useToast();
  const [elig, setElig] = useState(null);
  const [nearby, setNearby] = useState([]);
  const [history, setHistory] = useState([]);
  const [status, setStatus] = useState("loading");
  const [available, setAvailable] = useState(true);
  const [confirmFor, setConfirmFor] = useState(null);
  const [accepted, setAccepted] = useState({}); // id -> { hospitalName, address }
  const [city, setCity] = useState(user?.city || CITIES[0]);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setStatus("loading");
    try {
      const [e, n, h] = await Promise.all([
        getDonorEligibility(user.id),
        listNearbyRequests(user.city),
        listDonorHistory(user.id),
      ]);
      setElig(e);
      setNearby(n);
      setHistory(h);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [user?.id, user?.city]);

  useEffect(() => {
    load();
  }, [load]);

  const progressPct = useMemo(() => {
    if (!elig || elig.eligible) return 100;
    return Math.round(
      ((elig.waitDays - elig.daysRemaining) / elig.waitDays) * 100,
    );
  }, [elig]);

  async function doAccept(req) {
    try {
      const result = await acceptDonation(req.id);
      const hospital = result?.hospital || {};
      setAccepted((m) => ({
        ...m,
        [req.id]: {
          hospitalName: hospital.name || "Hospital",
          address: hospital.address || "",
          phone: hospital.phone || "",
        },
      }));
      setConfirmFor(null);
      toast.success("Thank you. The hospital has been notified.");
      // Refresh data to update eligibility and history
      load();
    } catch (e) {
      toast.error(e.message);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <div className="max-w-[520px] mx-auto flex flex-col gap-5">
            <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
              Welcome, {user?.name?.split(" ")[0] || "donor"}
            </h1>

            {status === "loading" ? (
              <BLSkeleton className="h-28 w-full rounded-[12px]" />
            ) : elig ? (
              <div
                className="p-4 rounded-[12px] border"
                style={{
                  backgroundColor: elig.eligible
                    ? "var(--bl-mint-tint)"
                    : "var(--bl-lavender-tint)",
                  borderColor: "var(--bl-border)",
                }}
                data-testid="donor-eligibility"
              >
                {elig.eligible ? (
                  <>
                    <p className="text-base font-medium">You can donate now</p>
                    <p className="text-sm text-[var(--bl-text-secondary)]">
                      Thank you for being ready to help.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-base font-medium">
                      Eligible again on {formatDate(elig.eligibleOn)}
                    </p>
                    <div className="mt-2">
                      <div className="h-2 w-full rounded-full bg-[var(--bl-neutral-bg)] overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${progressPct}%`,
                            backgroundColor: "var(--bl-teal)",
                          }}
                          aria-valuenow={progressPct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          role="progressbar"
                          aria-label="Days until eligible"
                        />
                      </div>
                      <p className="mt-1 text-[13px] text-[var(--bl-text-secondary)]">
                        {elig.daysRemaining} days remaining
                      </p>
                    </div>
                  </>
                )}
              </div>
            ) : null}

            {/* Availability toggle */}
            <BLCard>
              <label className="flex items-center justify-between gap-3">
                <span>
                  <span className="text-sm font-medium block">
                    Available for emergency alerts
                  </span>
                  <span className="text-[13px] text-[var(--bl-text-secondary)]">
                    {available ? "On — we may notify you" : "Off — you will not get alerts"}
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={available}
                  disabled={!elig?.eligible}
                  onClick={() => setAvailable((v) => !v)}
                  className="relative inline-flex items-center h-6 w-11 rounded-full bl-transition"
                  style={{
                    backgroundColor: available
                      ? "var(--bl-teal)"
                      : "var(--bl-neutral-bg)",
                    opacity: !elig?.eligible ? 0.5 : 1,
                    cursor: !elig?.eligible ? "not-allowed" : "pointer",
                  }}
                  data-testid="donor-availability-toggle"
                >
                  <span
                    className="inline-block h-5 w-5 rounded-full bg-white shadow"
                    style={{
                      transform: available ? "translateX(22px)" : "translateX(2px)",
                      transition: "transform 150ms ease",
                    }}
                  />
                </button>
              </label>
              {!elig?.eligible ? (
                <p className="mt-2 text-[13px] text-[var(--bl-text-secondary)]">
                  Available again after your waiting period.
                </p>
              ) : null}
            </BLCard>

            {/* Nearby requests */}
            <section>
              <h2 className="text-[20px] leading-7 font-medium mb-3 flex items-center gap-2">
                Nearby requests <SimulatedInventoryBadge />
              </h2>
              {status === "loading" ? (
                <BLSkeleton className="h-28 w-full rounded-[12px]" />
              ) : nearby.length === 0 ? (
                <BLCard>
                  <EmptyState message="No nearby requests right now." />
                </BLCard>
              ) : (
                <div className="flex flex-col gap-3">
                  {nearby.map((r) => {
                    const acc = accepted[r.id];
                    return (
                      <BLCard key={r.id} data-testid={`donor-req-${r.id}`}>
                        <div className="flex items-start gap-3">
                          <div>
                            <div className="text-[22px] leading-7 font-medium">
                              {r.bloodGroup}
                            </div>
                            <div className="text-[13px] text-[var(--bl-text-secondary)]">
                              {COMPONENTS[r.component] || r.component}
                            </div>
                            <div className="text-sm">{formatUnits(r.units)}</div>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <BLBadge variant={URGENCY_VARIANT[r.urgency] || "neutral"}>
                                {r.urgency}
                              </BLBadge>
                              <span className="text-[13px] text-[var(--bl-text-secondary)]">
                                4.2 km · {r.city || city}
                              </span>
                            </div>
                          </div>
                        </div>
                        {acc ? (
                          <div
                            className="mt-3 p-3 rounded-[10px] text-sm"
                            style={{ backgroundColor: "var(--bl-mint-tint)" }}
                          >
                            <p className="font-medium">{acc.hospitalName}</p>
                            <p className="text-[13px] text-[var(--bl-text-secondary)]">
                              {acc.address}
                            </p>
                            <div className="mt-2 flex flex-col sm:flex-row gap-2">
                              <BLButton
                                variant="secondary"
                                size="sm"
                                leftIcon={MapIcon}
                                onClick={() =>
                                  window.open(
                                    `https://www.openstreetmap.org/search?query=${encodeURIComponent(
                                      acc.address,
                                    )}`,
                                    "_blank",
                                    "noopener,noreferrer",
                                  )
                                }
                                data-testid={`donor-directions-${r.id}`}
                              >
                                Get directions
                              </BLButton>
                              <BLButton
                                size="sm"
                                leftIcon={Phone}
                                onClick={() => toast.info("Call started.")}
                                data-testid={`donor-call-${r.id}`}
                              >
                                Call hospital
                              </BLButton>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-3 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
                            {!elig?.eligible ? (
                              <p className="text-[13px] text-[var(--bl-text-secondary)]">
                                Available again after your waiting period.
                              </p>
                            ) : null}
                            <BLButton
                              leftIcon={HeartHandshake}
                              disabled={!elig?.eligible}
                              onClick={() => setConfirmFor(r)}
                              data-testid={`donor-accept-${r.id}`}
                            >
                              I can donate
                            </BLButton>
                          </div>
                        )}
                      </BLCard>
                    );
                  })}
                </div>
              )}
            </section>

            {/* History */}
            <section>
              <h2 className="text-[20px] leading-7 font-medium mb-3">
                Donation history
              </h2>
              {history.length === 0 ? (
                <BLCard>
                  <p className="text-sm text-[var(--bl-text-secondary)]">
                    No donations recorded yet.
                  </p>
                </BLCard>
              ) : (
                <div className="flex flex-col gap-2">
                  {history.map((h) => (
                    <BLCard key={h.id}>
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium">{h.place}</div>
                          <div className="text-[13px] text-[var(--bl-text-secondary)]">
                            {formatDate(h.at)} · {h.bloodGroup}
                          </div>
                        </div>
                        <BLBadge variant="healthy">Donated</BLBadge>
                      </div>
                    </BLCard>
                  ))}
                </div>
              )}
            </section>

            {/* Profile */}
            <section>
              <h2 className="text-[20px] leading-7 font-medium mb-3">Your profile</h2>
              <BLCard>
                <div className="flex flex-col gap-3">
                  <Row k="Blood group" v={user?.bloodGroup || "—"} />
                  <div>
                    <p className="text-[13px] text-[var(--bl-text-secondary)] mb-1">City</p>
                    <BLSelect
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      options={CITIES}
                      data-testid="donor-city"
                    />
                  </div>
                  <div>
                    <p className="text-[13px] text-[var(--bl-text-secondary)]">Phone</p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm">{maskPhone(user?.phone)}</span>
                      <BLButton variant="ghost" size="sm" data-testid="donor-edit-phone">
                        Edit
                      </BLButton>
                    </div>
                    <p className="mt-1 text-[13px] text-[var(--bl-text-secondary)]">
                      Never shown to anyone until you accept a request.
                    </p>
                  </div>
                </div>
              </BLCard>
            </section>
          </div>
        </PageContainer>
      </main>
      <Footer />

      {/* Confirm donation modal */}
      <BLModal
        open={!!confirmFor}
        onClose={() => setConfirmFor(null)}
        title="Confirm you can donate?"
        data-testid="donor-confirm-modal"
        footer={
          <>
            <BLButton variant="ghost" onClick={() => setConfirmFor(null)}>
              Not now
            </BLButton>
            <BLButton
              onClick={() => confirmFor && doAccept(confirmFor)}
              data-testid="donor-confirm-yes"
            >
              Yes, I can donate
            </BLButton>
          </>
        }
      >
        <p className="text-sm">
          By confirming, your contact details will be shared with the hospital
          so they can reach you.
        </p>
      </BLModal>
    </div>
  );
}

function Row({ k, v }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px] text-[var(--bl-text-secondary)]">{k}</span>
      <span className="text-sm">{v}</span>
    </div>
  );
}
