import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Phone, Users } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLSkeleton from "@/components/ui/BLSkeleton";
import BLModal from "@/components/ui/BLModal";
import ErrorState from "@/components/ui/ErrorState";
import StatusTimeline from "@/components/domain/StatusTimeline";
import CountdownTimer from "@/components/domain/CountdownTimer";
import {
  getRequest,
  cancelRequest,
  subscribeToRequest,
  getBankSummary,
  fulfilRequest,
} from "@/services/api";
import { useToast } from "@/components/ui/BLToast";
import {
  COMPONENTS,
  REQUEST_STATUS,
  STATUS_LABELS,
  URGENCY,
} from "@/lib/constants";
import {
  formatDateTime,
  formatRelative,
  formatUnits,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";

const URGENCY_VARIANT = {
  [URGENCY.CRITICAL]: "critical",
  [URGENCY.URGENT]: "urgent",
  [URGENCY.STANDARD]: "standard",
};

export default function RequestTracking() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [status, setStatus] = useState("loading");
  const [loadError, setLoadError] = useState(null);
  const [request, setRequest] = useState(null);
  const [bank, setBank] = useState(null);
  const [bags, setBags] = useState([]);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [connectionLost, setConnectionLost] = useState(
    typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("fail") === "1",
  );
  const prevStatusRef = useRef(null);

  const load = useCallback(async () => {
    setStatus("loading");
    setLoadError(null);
    try {
      const req = await getRequest(id);
      setRequest(req);
      prevStatusRef.current = req.status;
      if (req.assignedBankId) {
        try {
          const b = await getBankSummary(req.assignedBankId);
          setBank(b.bank);
        } catch {
          setBank(null);
        }
      }
      setStatus("ok");
    } catch (e) {
      setLoadError(e?.message || "We could not load this request.");
      setStatus("error");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Live updates — deps are only the IDs; we capture bank/toast via refs to
  // avoid re-subscribing on every render.
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const requestId = request?.id;
  useEffect(() => {
    if (!requestId) return undefined;
    const unsub = subscribeToRequest(requestId, async (updated) => {
      setRequest({ ...updated });
      // Fetch bank if newly assigned.
      const curBank = bankRef.current;
      if (updated.assignedBankId && (!curBank || curBank.id !== updated.assignedBankId)) {
        try {
          const b = await getBankSummary(updated.assignedBankId);
          setBank(b.bank);
        } catch {
          // ignore
        }
      }
      const prev = prevStatusRef.current;
      prevStatusRef.current = updated.status;
      if (prev && prev !== updated.status) {
        toastRef.current.info(
          `Status: ${STATUS_LABELS[updated.status] || updated.status}`,
        );
      }
    });
    return () => unsub && unsub();
  }, [requestId]);

  // Compute reserved bag rows from the bags list and the request's reservedBagIds.
  const reservedBagIds = request?.reservedBagIds;
  const bankIdForBags = bank?.id;
  useEffect(() => {
    if (!reservedBagIds?.length || !bankIdForBags) {
      setBags([]);
      return;
    }
    import("@/services/api").then((mod) =>
      mod.listBags(bankIdForBags).then((all) => {
        setBags(all.filter((b) => reservedBagIds.includes(b.id)));
      }).catch(() => setBags([])),
    );
  }, [reservedBagIds, bankIdForBags]);

  if (status === "loading") {
    return (
      <PageShell>
        <PageContainer>
          <BLSkeleton className="h-6 w-40 mb-4" />
          <BLSkeleton className="h-24 w-full rounded-[12px] mb-6" />
          <BLSkeleton className="h-16 w-full rounded-[12px] mb-6" />
          <BLSkeleton className="h-40 w-full rounded-[12px]" />
        </PageContainer>
      </PageShell>
    );
  }
  if (status === "error" || !request) {
    const notFound =
      !loadError ||
      /not found/i.test(loadError) ||
      /could not find/i.test(loadError);
    return (
      <PageShell>
        <PageContainer>
          <BLCard>
            <ErrorState
              message={
                notFound
                  ? "We could not find this request."
                  : "We could not load this request."
              }
              onRetry={notFound ? undefined : load}
              data-testid="tracking-error"
            />
            <div className="flex justify-center -mt-4">
              <BLButton onClick={() => navigate("/hospital")} data-testid="tracking-back-dashboard">
                Back to dashboard
              </BLButton>
            </div>
          </BLCard>
        </PageContainer>
      </PageShell>
    );
  }

  const cancelled = request.status === REQUEST_STATUS.CANCELLED;
  const isDispatchedOrDone =
    request.status === REQUEST_STATUS.DISPATCHED ||
    request.status === REQUEST_STATUS.FULFILLED;
  const canCancel = !isDispatchedOrDone && !cancelled;
  const banner = buildBanner(request, bank);
  const bankAccepted =
    request.status === REQUEST_STATUS.ACCEPTED_RESERVED ||
    request.status === REQUEST_STATUS.DISPATCHED ||
    request.status === REQUEST_STATUS.FULFILLED;

  return (
    <PageShell>
      <PageContainer>
        <button
          type="button"
          onClick={() => navigate("/hospital")}
          className="inline-flex items-center gap-1 text-sm text-[var(--bl-text-secondary)] hover:text-[var(--bl-primary)] bl-transition mb-4"
          data-testid="tracking-back"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          Back to dashboard
        </button>

        {/* Reconnect strip */}
        {connectionLost ? (
          <div
            className="mb-4 p-3 rounded-[10px] text-sm"
            style={{ backgroundColor: "var(--bl-urgent-bg)", color: "var(--bl-urgent-fg)" }}
            data-testid="tracking-reconnect"
          >
            Live updates paused. Trying to reconnect.
          </div>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 flex flex-col gap-6">
            {/* Banner */}
            <div
              className={cn(
                "p-4 rounded-[12px] border flex flex-col sm:flex-row sm:items-center gap-3",
              )}
              style={{
                backgroundColor: banner.bg,
                borderColor: "var(--bl-border)",
              }}
              data-testid="tracking-banner"
            >
              <div className="flex-1">
                <p className="text-sm font-medium text-[var(--bl-text-primary)]">
                  {banner.text}
                </p>
                {banner.sub ? (
                  <p className="mt-1 text-[13px] text-[var(--bl-text-secondary)]">
                    {banner.sub}
                  </p>
                ) : null}
              </div>
              {banner.showCountdown && request.acceptDeadline ? (
                <CountdownTimer
                  deadline={request.acceptDeadline}
                  data-testid="tracking-countdown"
                />
              ) : null}
            </div>

            {/* Timeline */}
            <BLCard>
              <h2 className="text-base font-medium mb-4">Status timeline</h2>
              <StatusTimeline
                statusHistory={request.statusHistory}
                currentStatus={request.status}
                data-testid="tracking-timeline"
              />
            </BLCard>

            {/* Donor outreach */}
            {request.escalatedToDonors ? (
              <BLCard data-testid="tracking-donor-card">
                <div className="flex items-start gap-3">
                  <Users
                    className="h-5 w-5 mt-0.5"
                    strokeWidth={1.5}
                    style={{ color: "var(--bl-teal)" }}
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="text-base font-medium">
                      Donor outreach in progress
                    </h2>
                    <p className="mt-1 text-sm text-[var(--bl-text-primary)]">
                      {request.donorsNotifiedCount || 0} eligible donor{(request.donorsNotifiedCount || 0) !== 1 ? 's' : ''} notified within 10 km.
                    </p>
                    {request.donorResponses && request.donorResponses.length > 0 ? (
                      <p className="mt-1 text-sm font-medium" style={{ color: "var(--bl-teal)" }}>
                        {request.donorResponses.length} donor{request.donorResponses.length !== 1 ? 's' : ''} accepted
                      </p>
                    ) : null}
                    <p className="mt-1 text-[13px] text-[var(--bl-text-secondary)]">
                      Donor contact details are shared only after a donor accepts.
                    </p>
                  </div>
                </div>
              </BLCard>
            ) : null}

            {/* Confirm received button (Dispatched status) */}
            {request.status === REQUEST_STATUS.DISPATCHED ? (
              <div>
                <BLButton
                  leftIcon={Check}
                  onClick={async () => {
                    try {
                      await fulfilRequest(request.id);
                      toast.success("Blood received. Request fulfilled.");
                      load();
                    } catch (err) {
                      toast.error(err.message || "Could not confirm receipt.");
                    }
                  }}
                  data-testid="tracking-confirm-received"
                >
                  Confirm received
                </BLButton>
              </div>
            ) : null}

            {/* Cancel button */}
            {canCancel ? (
              <div>
                <BLButton
                  variant="secondary"
                  onClick={() => setCancelOpen(true)}
                  data-testid="tracking-cancel"
                >
                  Cancel request
                </BLButton>
              </div>
            ) : null}
          </div>

          {/* Right column: details */}
          <aside className="lg:col-span-2">
            <BLCard>
              <h2 className="text-base font-medium">Request details</h2>
              <dl className="mt-3 flex flex-col gap-3">
                <Row k="Blood group" v={request.bloodGroup} />
                <Row
                  k="Component"
                  v={COMPONENTS[request.component] || request.component}
                />
                <Row k="Units" v={formatUnits(request.units)} />
                <Row
                  k="Urgency"
                  v={
                    <BLBadge variant={URGENCY_VARIANT[request.urgency] || "neutral"}>
                      {request.urgency}
                    </BLBadge>
                  }
                />
                <Row k="Created" v={formatRelative(request.createdAt)} />
                {request.urgency !== URGENCY.CRITICAL ? (
                  <Row k="Required by" v={formatDateTime(request.requiredBy)} />
                ) : null}
                <Row
                  k="Assigned bank"
                  v={bank ? bank.name : "Not assigned yet"}
                />
                {bank ? (
                  <Row k="Bank address" v={bank.address} />
                ) : null}
                {bankAccepted && bags.length > 0 ? (
                  <div>
                    <dt className="text-[13px] text-[var(--bl-text-secondary)] flex items-center gap-2">
                      Reserved units
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium" style={{backgroundColor:"var(--bl-lavender-tint,#ede9fe)",color:"var(--bl-text-secondary,#64748b)"}}>Simulated inventory</span>
                    </dt>
                    <dd className="mt-1 flex flex-col gap-1">
                      {bags.map((b) => (
                        <div
                          key={b.id}
                          className="text-sm text-[var(--bl-text-primary)] flex items-center justify-between gap-2"
                        >
                          <span>Bag {b.id.slice(-6).toUpperCase()}</span>
                          <span className="text-[13px] text-[var(--bl-text-secondary)]">
                            expires {formatDateTime(b.expiresOn)}
                          </span>
                        </div>
                      ))}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div className="mt-4">
                <BLButton
                  variant="secondary"
                  leftIcon={Phone}
                  disabled={!bankAccepted}
                  data-testid="tracking-call-bank"
                  onClick={() => toast.info("Call started with the bank.")}
                >
                  Call bank
                </BLButton>
                {!bankAccepted ? (
                  <p className="mt-1 text-[13px] text-[var(--bl-text-secondary)]">
                    Available after a bank accepts.
                  </p>
                ) : null}
              </div>
            </BLCard>
          </aside>
        </div>
      </PageContainer>
      <Footer />

      {/* Cancel confirmation (destructive — backdrop click does NOT close) */}
      <BLModal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this request?"
        confirmDestructive
        data-testid="cancel-modal"
        footer={
          <>
            <BLButton
              variant="danger"
              onClick={async () => {
                try {
                  await cancelRequest(request.id);
                  setCancelOpen(false);
                  toast.success("Request cancelled. Units returned to stock.");
                  // The subscription will update the view. For safety, reload once.
                  load();
                } catch (err) {
                  toast.error(err.message || "We could not cancel the request.");
                }
              }}
              data-testid="cancel-modal-confirm"
            >
              Cancel request
            </BLButton>
            <BLButton
              onClick={() => setCancelOpen(false)}
              data-testid="cancel-modal-keep"
            >
              Keep request
            </BLButton>
          </>
        }
      >
        <p className="text-sm text-[var(--bl-text-primary)]">
          Reserved units will return to the bank&apos;s stock.
        </p>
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

function Row({ k, v }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-[13px] text-[var(--bl-text-secondary)] shrink-0">
        {k}
      </dt>
      <dd className="text-sm text-[var(--bl-text-primary)] text-right break-words min-w-0">
        {v}
      </dd>
    </div>
  );
}

function buildBanner(request, bank) {
  const bankName = bank?.name || "the assigned bank";
  switch (request.status) {
    case REQUEST_STATUS.REQUESTED:
    case REQUEST_STATUS.MATCHED_NOTIFIED:
      return {
        text: "Waiting for a blood bank to accept.",
        bg: "var(--bl-lavender-tint)",
        showCountdown: request.urgency === URGENCY.CRITICAL,
      };
    case REQUEST_STATUS.ACCEPTED_RESERVED:
      return {
        text: `Units reserved for you at ${bankName}.`,
        bg: "var(--bl-mint-tint)",
      };
    case REQUEST_STATUS.DISPATCHED:
      return {
        text: "Blood is on its way.",
        sub: "ETA about 20 min.",
        bg: "var(--bl-mint-tint)",
      };
    case REQUEST_STATUS.FULFILLED:
      return {
        text: "Request fulfilled.",
        bg: "var(--bl-mint-tint)",
      };
    case REQUEST_STATUS.CANCELLED:
      return {
        text: "This request was cancelled.",
        bg: "var(--bl-neutral-bg)",
      };
    default:
      return {
        text: STATUS_LABELS[request.status] || request.status,
        bg: "var(--bl-lavender-tint)",
      };
  }
}
