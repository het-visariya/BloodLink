import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, ChevronDown, Pencil, Phone } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLSkeleton from "@/components/ui/BLSkeleton";
import BLModal from "@/components/ui/BLModal";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import FreshnessLabel from "@/components/domain/FreshnessLabel";
import CountdownTimer from "@/components/domain/CountdownTimer";
import { SimulatedInventoryBadge, DirectoryContact } from "@/components/domain/ProvenanceBadge";
import MapView from "@/components/domain/MapView";
import { getRequest, getMatches, sendRequestToBank, getBankSummary, escalateRequest, subscribeToStockUpdates } from "@/services/api";
import { useToast } from "@/components/ui/BLToast";
import {
  CRITICAL_ACCEPT_WINDOW_SECONDS,
  COMPONENTS,
  URGENCY,
  BLOOD_GROUPS,
  classifyStock,
} from "@/lib/constants";
import { formatDistanceKm, formatEtaMin, formatUnits } from "@/lib/formatters";

const URGENCY_VARIANT = {
  [URGENCY.CRITICAL]: "critical",
  [URGENCY.URGENT]: "urgent",
  [URGENCY.STANDARD]: "standard",
};

export default function MatchResults() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [status, setStatus] = useState("loading"); // loading | ok | error | none
  const [request, setRequest] = useState(null);
  const [matches, setMatches] = useState([]);
  const [radiusKm, setRadiusKm] = useState(10);
  const [sortBy, setSortBy] = useState("best");
  const [sentBankIds, setSentBankIds] = useState(new Set());
  const [selectedBankId, setSelectedBankId] = useState(null);
  const [showMapMobile, setShowMapMobile] = useState(false);
  const [detailsBank, setDetailsBank] = useState(null);

  const load = useCallback(
    async (opts = {}) => {
      setStatus("loading");
      try {
        const req = await getRequest(id);
        setRequest(req);
        const list = await getMatches(req.id, {
          radiusKm: opts.radiusKm ?? radiusKm,
          sortBy: "best",
          includeAlternatives: true,
        });
        setMatches(list);
        setStatus(list.length === 0 ? "none" : "ok");
        if (list[0]) setSelectedBankId(list[0].bank.id);
      } catch (e) {
        setStatus("error");
      }
    },
    [id, radiusKm],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Real-time: refresh match list when any bank stock changes
  const [freshAt, setFreshAt] = useState(null);
  useEffect(() => {
    const off = subscribeToStockUpdates(() => {
      load().then(() => setFreshAt(new Date().toISOString()));
    });
    return off;
  }, [load]);

  const sortedMatches = useMemo(() => {
    const exact = matches.filter((m) => !m.isCompatibleAlternative);
    const alt = matches.filter((m) => m.isCompatibleAlternative);
    const cmp =
      sortBy === "fastest"
        ? (a, b) => a.etaMinutes - b.etaMinutes
        : (a, b) => {
            // Use server-computed rank (already applies Q<1 after Q==1 rule)
            return (a.rank || 0) - (b.rank || 0);
          };
    return [...[...exact].sort(cmp), ...[...alt].sort(cmp)];
  }, [matches, sortBy]);

  const pins = useMemo(
    () =>
      sortedMatches.map((m, i) => ({
        id: m.bank.id,
        lat: m.bank.lat,
        lng: m.bank.lng,
        label: m.bank.name,
        color:
          m.unitsAvailable === 0
            ? "rose"
            : m.unitsAvailable < (request?.units || 1)
              ? "amber"
              : "teal",
        rankNumber: i + 1,
      })),
    [sortedMatches, request?.units],
  );

  const critical = request?.urgency === URGENCY.CRITICAL;
  const alertedBankIds = new Set(request?.alertedBankIds || []);

  async function onSend(bank) {
    try {
      await sendRequestToBank(id, bank.id);
      setSentBankIds((s) => new Set([...s, bank.id]));
      toast.success(`Request sent to ${bank.name}`);
    } catch (err) {
      const msg = err.message || "We could not notify the bank.";
      if (msg.includes("no longer has enough")) {
        toast.warning("Stock just changed. Showing updated banks.");
        load();
      } else {
        toast.error(msg);
      }
    }
  }

  if (status === "loading" && !request) {
    return (
      <PageShell>
        <PageContainer>
          <BLCard>
            <BLSkeleton className="h-6 w-56" />
            <div className="mt-4 flex flex-wrap gap-2">
              <BLSkeleton className="h-6 w-14 rounded-full" />
              <BLSkeleton className="h-6 w-20 rounded-full" />
              <BLSkeleton className="h-6 w-16 rounded-full" />
            </div>
          </BLCard>
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-5 gap-6">
            <div className="lg:col-span-3 flex flex-col gap-3">
              <MatchSkeleton />
              <MatchSkeleton />
              <MatchSkeleton />
            </div>
            <div className="lg:col-span-2">
              <BLSkeleton className="h-[420px] w-full rounded-[12px]" />
            </div>
          </div>
        </PageContainer>
      </PageShell>
    );
  }

  if (status === "error" || !request) {
    return (
      <PageShell>
        <PageContainer>
          <BLCard>
            <ErrorState message="We could not load matches." onRetry={() => load()} />
          </BLCard>
        </PageContainer>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageContainer>
        <button
          type="button"
          onClick={() => navigate("/hospital")}
          className="inline-flex items-center gap-1 text-sm text-[var(--bl-text-secondary)] hover:text-[var(--bl-primary)] bl-transition mb-4"
          data-testid="matches-back"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          Back to dashboard
        </button>

        {/* Summary */}
        <BLCard>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex flex-wrap items-center gap-2">
              <BLBadge variant="neutral">{request.bloodGroup}</BLBadge>
              <BLBadge variant="neutral">
                {COMPONENTS[request.component] || request.component}
              </BLBadge>
              <BLBadge variant="neutral">{formatUnits(request.units)}</BLBadge>
              <BLBadge variant={URGENCY_VARIANT[request.urgency] || "neutral"}>
                {request.urgency}
              </BLBadge>
            </div>
            <BLButton
              variant="ghost"
              leftIcon={Pencil}
              onClick={() =>
                navigate("/hospital/new", { state: { editingRequest: request } })
              }
              data-testid="matches-edit"
            >
              Edit request
            </BLButton>
          </div>
        </BLCard>

        {/* Critical banner */}
        {critical ? (
          <div
            className="mt-6 p-4 rounded-[12px] border"
            style={{
              backgroundColor: "var(--bl-rose-tint)",
              borderColor: "var(--bl-border)",
            }}
            data-testid="matches-critical-banner"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <p className="text-sm font-medium text-[var(--bl-text-primary)]">
                Alerts sent to the top 3 banks
              </p>
              {request.acceptDeadline ? (
                <CountdownTimer
                  deadline={request.acceptDeadline}
                  data-testid="matches-critical-countdown"
                />
              ) : null}
            </div>
            <p className="mt-1 text-[13px] text-[var(--bl-text-secondary)]">
              If no bank accepts, we will notify verified donors within 10 km.
            </p>
          </div>
        ) : null}

        {/* Toolbar */}
        <div className="mt-6 flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-[20px] leading-7 font-medium flex items-center gap-2">
            Closest banks for your request <SimulatedInventoryBadge />
          </h2>
          <div
            role="radiogroup"
            aria-label="Sort by"
            className="inline-flex p-1 rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-surface)]"
            data-testid="matches-sort"
          >
            {[
              { v: "best", l: "Best match" },
              { v: "fastest", l: "Fastest" },
            ].map((opt) => (
              <button
                key={opt.v}
                type="button"
                role="radio"
                aria-checked={sortBy === opt.v}
                onClick={() => setSortBy(opt.v)}
                className={`h-9 px-3 rounded-[8px] text-sm bl-transition ${
                  sortBy === opt.v
                    ? "bg-[var(--bl-primary)] text-white"
                    : "text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)]"
                }`}
                data-testid={`matches-sort-${opt.v}`}
              >
                {opt.l}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        {status === "none" ? (
          <BLCard className="mt-6">
            <EmptyState
              message="No banks with matching stock nearby."
              data-testid="matches-empty"
            />
            <div className="flex flex-col sm:flex-row gap-3 justify-center -mt-4">
              <BLButton
                variant="secondary"
                onClick={() => {
                  setRadiusKm(25);
                  load({ radiusKm: 25 });
                  toast.info("Searching within 25 km.");
                }}
                data-testid="matches-widen-search"
              >
                Widen search to 25 km
              </BLButton>
              <BLButton
                onClick={async () => {
                  try {
                    const result = await escalateRequest(id);
                    const count = result?.notified ?? 0;
                    if (count > 0) {
                      toast.success(`${count} eligible donor${count !== 1 ? 's' : ''} notified.`);
                    } else {
                      toast.info("No eligible donors within 10 km right now. We will keep your request open.");
                    }
                  } catch (err) {
                    if (err.status === 409) {
                      toast.info(err.message);
                    } else {
                      toast.error(err.message || "Could not notify donors.");
                    }
                  }
                }}
                data-testid="matches-notify-donors"
              >
                Notify donors
              </BLButton>
            </div>
          </BLCard>
        ) : (
          <>
            {/* Mobile map toggle */}
            <div className="lg:hidden mt-4">
              <BLButton
                variant="secondary"
                onClick={() => setShowMapMobile((v) => !v)}
                data-testid="matches-show-map"
              >
                {showMapMobile ? "Hide map" : "Show map"}
                <ChevronDown
                  className={`h-4 w-4 ml-1 transition-transform ${showMapMobile ? "rotate-180" : ""}`}
                  strokeWidth={1.5}
                />
              </BLButton>
              {showMapMobile ? (
                <div className="mt-3">
                  <MapView
                    pins={pins}
                    selectedId={selectedBankId}
                    onPinClick={setSelectedBankId}
                    height={260}
                  />
                </div>
              ) : null}
            </div>

            <div className="mt-6 grid grid-cols-1 lg:grid-cols-5 gap-6">
              {/* List */}
              <div className="lg:col-span-3 flex flex-col gap-3">
                {sortedMatches.map((m, idx) => {
                  const unitsOk = m.unitsAvailable >= (request.units || 1);
                  const stockClass = unitsOk
                    ? classifyStock(m.unitsAvailable)
                    : "shortage";
                  const stockLabel =
                    stockClass === "healthy"
                      ? "Healthy"
                      : stockClass === "low"
                        ? "Low"
                        : "Shortage";
                  const isAlertedTop3 = critical && alertedBankIds.has(m.bank.id);
                  const alreadySent = sentBankIds.has(m.bank.id);
                  const sendDisabled = critical ? isAlertedTop3 : alreadySent;
                  const sendLabel = isAlertedTop3
                    ? "Alert sent"
                    : alreadySent
                      ? "Request sent"
                      : "Send request";
                  const bestMatchBadge =
                    sortBy === "best" && idx === 0 && !m.isCompatibleAlternative;

                  return (
                    <article
                      key={m.bank.id + (m.alternativeGroup || "")}
                      className="bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] p-4 sm:p-5 bl-transition"
                      style={{ boxShadow: "var(--bl-shadow)" }}
                      onMouseEnter={() => setSelectedBankId(m.bank.id)}
                      data-testid={`match-card-${m.bank.id}`}
                    >
                      <div className="flex items-start gap-4">
                        <span
                          className="h-9 w-9 rounded-full inline-flex items-center justify-center text-white text-sm font-medium shrink-0"
                          style={{ backgroundColor: "var(--bl-primary)" }}
                          aria-hidden="true"
                        >
                          {idx + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-medium">
                              {m.bank.name}
                            </h3>
                            <BLBadge variant="neutral">{m.bank.type}</BLBadge>
                            {bestMatchBadge ? (
                              <BLBadge variant="healthy" icon={Check}>
                                Best match
                              </BLBadge>
                            ) : null}
                            {isAlertedTop3 ? (
                              <BLBadge variant="info">Alert sent</BLBadge>
                            ) : null}
                          </div>
                          <div className="mt-1 text-[13px] text-[var(--bl-text-secondary)] inline-flex items-center gap-1.5 flex-wrap">
                            {formatDistanceKm(m.distanceKm)},{" "}
                            about {m.etaMinutes} min
                            {m.etaSource === "estimate" ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium border"
                                style={{
                                  backgroundColor: "var(--bl-lavender-tint)",
                                  borderColor: "var(--bl-border)",
                                  color: "var(--bl-text-secondary)",
                                }}
                                title="Estimated from straight-line distance"
                                data-testid={`match-eta-estimated-${m.bank.id}`}
                              >
                                Estimated
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="text-sm text-[var(--bl-text-primary)]">
                              {m.unitsAvailable} units of{" "}
                              {m.isCompatibleAlternative
                                ? m.alternativeGroup
                                : request.bloodGroup}{" "}
                              {(COMPONENTS[request.component] || request.component).toLowerCase()} available
                            </span>
                            <BLBadge variant={stockClass}>{stockLabel}</BLBadge>
                            {m.matchScore != null && (
                              <span className="text-[11px] text-zinc-500" data-testid={`match-score-${m.bank.id}`}>
                                Score {m.matchScore}
                              </span>
                            )}
                          </div>
                          {m.expiringUnits > 0 ? (
                            <div className="mt-2">
                              <BLBadge variant="expiring">
                                {m.expiringUnits} unit{m.expiringUnits !== 1 ? "s" : ""} expiring within 5 days
                              </BLBadge>
                            </div>
                          ) : null}
                          <div className="mt-2">
                            <FreshnessLabel updatedAt={freshAt || m.bank.lastStockUpdateAt} />
                          </div>
                          <p className="mt-2 text-[13px] text-[var(--bl-text-secondary)]" data-testid={`match-reason-${m.bank.id}`}>
                            {m.reason || m.reasonCode}
                          </p>
                          {m.isCompatibleAlternative ? (
                            <div
                              className="mt-3 p-3 rounded-[10px] text-sm"
                              style={{ backgroundColor: "var(--bl-lavender-tint)" }}
                            >
                              <div className="flex items-center gap-2 mb-1">
                                <BLBadge variant="info">
                                  Compatible alternative
                                </BLBadge>
                              </div>
                              <p className="text-[13px] text-[var(--bl-text-primary)]">
                                Exact group not in stock. {m.alternativeGroup}{" "}
                                {(COMPONENTS[request.component] || request.component).toLowerCase()} available.
                                Needs clinical verification before use.
                              </p>
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <div className="mt-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
                        <BLButton
                          variant="ghost"
                          onClick={() => setDetailsBank(m.bank)}
                          data-testid={`match-details-${m.bank.id}`}
                        >
                          Details
                        </BLButton>
                        <BLButton
                          disabled={sendDisabled || m.unitsAvailable === 0}
                          leftIcon={
                            sendDisabled && !isAlertedTop3 ? Check : undefined
                          }
                          onClick={() => onSend(m.bank)}
                          data-testid={`match-send-${m.bank.id}`}
                        >
                          {m.unitsAvailable === 0
                            ? "No units"
                            : sendDisabled
                              ? sendLabel
                              : "Send request"}
                        </BLButton>
                      </div>
                    </article>
                  );
                })}
                {/* Note when no alternatives possible for WHOLE_BLOOD/PLATELETS */}
                {request && sortedMatches.every((m) => m.unitsAvailable === 0 || m.isCompatibleAlternative) &&
                  !sortedMatches.some((m) => m.isCompatibleAlternative) &&
                  (request.component === "WHOLE_BLOOD" || request.component === "PLATELETS") && (
                  <BLCard className="border-amber-500/30" data-testid="no-alt-note">
                    <p className="text-sm text-zinc-300">
                      Exact group not in stock. Ask a nearby bank about alternatives.
                    </p>
                  </BLCard>
                )}
              </div>

              {/* Map (desktop sticky) */}
              <aside className="hidden lg:block lg:col-span-2">
                <div className="sticky top-20">
                  <MapView
                    pins={pins}
                    selectedId={selectedBankId}
                    onPinClick={setSelectedBankId}
                    height={480}
                  />
                </div>
              </aside>
            </div>
          </>
        )}

        {/* Footer CTA */}
        <div className="mt-8 flex justify-center">
          <BLButton
            onClick={() => navigate(`/hospital/request/${id}`)}
            data-testid="matches-track"
          >
            Track this request
          </BLButton>
        </div>
      </PageContainer>
      <Footer />

      <BLModal
        open={!!detailsBank}
        onClose={() => setDetailsBank(null)}
        title={detailsBank?.name || "Bank details"}
        data-testid="bank-details-modal"
        footer={
          <BLButton onClick={() => setDetailsBank(null)} data-testid="bank-details-close">
            Close
          </BLButton>
        }
      >
        {detailsBank ? <BankDetails bank={detailsBank} /> : null}
      </BLModal>
    </PageShell>
  );
}

function PageShell({ children }) {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">{children}</main>
    </div>
  );
}

function MatchSkeleton() {
  return (
    <BLCard>
      <div className="flex gap-4">
        <BLSkeleton className="h-10 w-10 rounded-full" />
        <div className="flex-1 flex flex-col gap-2">
          <BLSkeleton className="h-4 w-40" />
          <BLSkeleton className="h-3 w-56" />
          <BLSkeleton className="h-3 w-48" />
        </div>
      </div>
    </BLCard>
  );
}

function BankDetails({ bank }) {
  const [state, setState] = useState({ loading: true, stock: null, error: null });
  useEffect(() => {
    let active = true;
    setState({ loading: true, stock: null, error: null });
    getBankSummary(bank.id)
      .then((r) => {
        if (active) setState({ loading: false, stock: r.stock, error: null });
      })
      .catch((e) => {
        if (active) setState({ loading: false, stock: null, error: e.message });
      });
    return () => {
      active = false;
    };
  }, [bank.id]);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="text-[13px] text-[var(--bl-text-secondary)]">Address</div>
        <div className="text-sm">{bank.address}</div>
      </div>
      <div>
        <div className="text-[13px] text-[var(--bl-text-secondary)]">Phone</div>
        <div className="text-sm">
          <DirectoryContact phone={bank.contactPhone || "Not listed"} />
        </div>
      </div>
      <div>
        <div className="text-[13px] text-[var(--bl-text-secondary)] mb-1">
          Stock by group
        </div>
        {state.loading ? (
          <div className="grid grid-cols-4 gap-2">
            {BLOOD_GROUPS.map((g) => (
              <BLSkeleton key={g} className="h-10 rounded-[8px]" />
            ))}
          </div>
        ) : state.error ? (
          <p className="text-sm text-[var(--bl-critical-fg)]">{state.error}</p>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {BLOOD_GROUPS.map((g) => {
              const n = state.stock?.[g] || 0;
              const klass = classifyStock(n);
              const bg =
                klass === "healthy"
                  ? "var(--bl-healthy-bg)"
                  : klass === "low"
                    ? "var(--bl-urgent-bg)"
                    : "var(--bl-critical-bg)";
              const fg =
                klass === "healthy"
                  ? "var(--bl-healthy-fg)"
                  : klass === "low"
                    ? "var(--bl-urgent-fg)"
                    : "var(--bl-critical-fg)";
              return (
                <div
                  key={g}
                  className="rounded-[8px] p-2 text-center"
                  style={{ backgroundColor: bg, color: fg }}
                >
                  <div className="text-[13px] font-medium">{g}</div>
                  <div className="text-base font-medium">{n}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
