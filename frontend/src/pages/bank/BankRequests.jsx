import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLModal from "@/components/ui/BLModal";
import BLSkeleton from "@/components/ui/BLSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import StatusTimeline from "@/components/domain/StatusTimeline";
import CountdownTimer from "@/components/domain/CountdownTimer";
import { useAuth } from "@/hooks/useAuth";
import { SimulatedInventoryBadge } from "@/components/domain/ProvenanceBadge";
import { useToast } from "@/components/ui/BLToast";
import {
  listBankRequests,
  bankAcceptRequest,
  bankDispatchRequest,
  pickBagsFEFO,
  getBankSummary,
} from "@/services/api";
import { COMPONENTS, URGENCY } from "@/lib/constants";
import { formatRelative, formatUnits } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const TABS = [
  { v: "incoming", l: "Incoming" },
  { v: "accepted", l: "Accepted" },
  { v: "dispatched", l: "Dispatched" },
  { v: "completed", l: "Completed" },
];

export default function BankRequests() {
  const { user } = useAuth();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") || "incoming";
  const [status, setStatus] = useState("loading");
  const [rows, setRows] = useState([]);
  const [bank, setBank] = useState(null);
  const [counts, setCounts] = useState({});
  const [acceptModal, setAcceptModal] = useState(null);
  const [dispatchModal, setDispatchModal] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user?.bankId) return;
    setStatus("loading");
    try {
      const [listForTab, b, allCounts] = await Promise.all([
        listBankRequests(user.bankId, tab),
        getBankSummary(user.bankId),
        (async () => {
          const out = {};
          for (const t of TABS) {
            out[t.v] = (await listBankRequests(user.bankId, t.v)).length;
          }
          return out;
        })(),
      ]);
      setRows(listForTab);
      setBank(b.bank);
      setCounts(allCounts);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [user?.bankId, tab]);

  useEffect(() => {
    load();
  }, [load]);

  function openAccept(req) {
    const picks = pickBagsFEFO(user.bankId, req.bloodGroup, req.component, req.units);
    setAcceptModal({ request: req, bags: picks });
  }

  async function doAccept() {
    if (!acceptModal) return;
    setBusy(true);
    try {
      await bankAcceptRequest(user.bankId, bank.name, acceptModal.request.id);
      toast.success("Units reserved.");
      setAcceptModal(null);
      setSp({ tab: "accepted" });
      load();
    } catch (e) {
      toast.error(e.message);
      setAcceptModal(null);
      load();
    } finally {
      setBusy(false);
    }
  }

  async function doDispatch() {
    if (!dispatchModal) return;
    setBusy(true);
    try {
      await bankDispatchRequest(user.bankId, bank.name, dispatchModal.id);
      toast.success("Marked as dispatched.");
      setDispatchModal(null);
      setSp({ tab: "dispatched" });
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <PageContainer>
        <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium flex items-center gap-2">
          Requests <SimulatedInventoryBadge />
        </h1>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Request tabs"
          className="mt-6 inline-flex p-1 rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-surface)] overflow-auto max-w-full"
          data-testid="bank-requests-tabs"
        >
          {TABS.map((t) => {
            const active = tab === t.v;
            return (
              <button
                key={t.v}
                role="tab"
                aria-selected={active}
                onClick={() => setSp({ tab: t.v })}
                className={cn(
                  "h-9 px-3 rounded-[8px] text-sm bl-transition inline-flex items-center gap-1 whitespace-nowrap",
                  active
                    ? "bg-[var(--bl-primary)] text-white"
                    : "text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)]",
                )}
                data-testid={`bank-requests-tab-${t.v}`}
              >
                {t.l}
                <span
                  className={cn(
                    "text-[12px] px-1.5 rounded-full",
                    active ? "bg-white/20" : "bg-[var(--bl-neutral-bg)] text-[var(--bl-neutral-fg)]",
                  )}
                >
                  {counts[t.v] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-6">
          {status === "loading" ? (
            <BLSkeleton className="h-28 w-full rounded-[12px]" />
          ) : status === "error" ? (
            <BLCard>
              <ErrorState message="We could not load requests." onRetry={load} />
            </BLCard>
          ) : rows.length === 0 ? (
            <BLCard>
              <EmptyState message="Nothing here yet." />
            </BLCard>
          ) : (
            <div className="flex flex-col gap-3">
              {rows.map((r) => (
                <RequestItem
                  key={r.id}
                  request={r}
                  tab={tab}
                  onAccept={() => openAccept(r)}
                  onDispatch={() => setDispatchModal(r)}
                />
              ))}
            </div>
          )}
        </div>
      </PageContainer>
      <Footer />

      {/* Accept modal */}
      <BLModal
        open={!!acceptModal}
        onClose={() => setAcceptModal(null)}
        title="Accept this request?"
        confirmDestructive
        data-testid="bank-accept-modal"
        footer={
          <>
            <BLButton variant="ghost" onClick={() => setAcceptModal(null)} data-testid="bank-accept-cancel">
              Cancel
            </BLButton>
            <BLButton loading={busy} onClick={doAccept} data-testid="bank-accept-confirm">
              Confirm and reserve
            </BLButton>
          </>
        }
      >
        {acceptModal ? (
          <>
            <p className="text-sm">
              {formatUnits(acceptModal.request.units)} of{" "}
              {acceptModal.request.bloodGroup}{" "}
              {(COMPONENTS[acceptModal.request.component] || acceptModal.request.component).toLowerCase()}{" "}
              will be reserved and removed from your available stock.
            </p>
            <div className="mt-3">
              <p className="text-[13px] text-[var(--bl-text-secondary)] mb-1">
                Bags to reserve (earliest expiry first)
              </p>
              {acceptModal.bags.length === 0 ? (
                <p className="text-sm text-[var(--bl-critical-fg)]">
                  Not enough units available.
                </p>
              ) : (
                <ul className="text-sm flex flex-col gap-1">
                  {acceptModal.bags.map((b) => (
                    <li key={b.id}>
                      Bag {b.id.slice(-6).toUpperCase()} · expires {formatRelative(b.expiresOn)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </BLModal>

      {/* Dispatch modal */}
      <BLModal
        open={!!dispatchModal}
        onClose={() => setDispatchModal(null)}
        title="Mark as dispatched?"
        confirmDestructive
        data-testid="bank-dispatch-modal"
        footer={
          <>
            <BLButton variant="ghost" onClick={() => setDispatchModal(null)}>
              Cancel
            </BLButton>
            <BLButton loading={busy} onClick={doDispatch} data-testid="bank-dispatch-confirm">
              Confirm
            </BLButton>
          </>
        }
      >
        <p className="text-sm">
          The reserved units will be marked as dispatched.
        </p>
      </BLModal>
    </Shell>
  );
}

function RequestItem({ request, tab, onAccept, onDispatch }) {
  const critical = request.urgency === URGENCY.CRITICAL;
  return (
    <article
      className={cn(
        "bg-[var(--bl-surface)] border border-[var(--bl-border)] p-4 sm:p-5",
        critical ? "bl-critical-card" : "rounded-[12px]",
      )}
      style={{ boxShadow: "var(--bl-shadow)" }}
      data-testid={`bank-req-${request.id}`}
    >
      <div className="flex flex-wrap items-start gap-4">
        <div>
          <div className="text-[22px] leading-7 font-medium">{request.bloodGroup}</div>
          <div className="text-[13px] text-[var(--bl-text-secondary)]">
            {COMPONENTS[request.component] || request.component}
          </div>
          <div className="text-sm">{formatUnits(request.units)}</div>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <BLBadge
              variant={
                critical ? "critical" : request.urgency === URGENCY.URGENT ? "urgent" : "standard"
              }
            >
              {request.urgency}
            </BLBadge>
            {request.acceptDeadline && critical && tab === "incoming" ? (
              <CountdownTimer deadline={request.acceptDeadline} />
            ) : null}
          </div>
          <div className="mt-3">
            <StatusTimeline
              statusHistory={request.statusHistory}
              currentStatus={request.status}
              compact
            />
          </div>
          {request.reservedBagIds?.length > 0 ? (
            <div className="mt-2 text-[13px] text-[var(--bl-text-secondary)]">
              Reserved bags:{" "}
              {request.reservedBagIds
                .map((id) => id.slice(-6).toUpperCase())
                .join(", ")}
            </div>
          ) : null}
        </div>
        <div className="flex flex-col gap-2 w-full sm:w-auto">
          {tab === "incoming" ? (
            <BLButton onClick={onAccept} data-testid={`bank-req-accept-${request.id}`}>
              Accept request
            </BLButton>
          ) : tab === "accepted" ? (
            <BLButton onClick={onDispatch} data-testid={`bank-req-dispatch-${request.id}`}>
              Mark as dispatched
            </BLButton>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function Shell({ children }) {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">{children}</main>
    </div>
  );
}
