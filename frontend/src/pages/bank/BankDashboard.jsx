import React, { useCallback, useEffect, useState, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Inbox } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import { playTwoToneBeep } from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLSkeleton from "@/components/ui/BLSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import FreshnessLabel from "@/components/domain/FreshnessLabel";
import CountdownTimer from "@/components/domain/CountdownTimer";
import { SimulatedInventoryBadge } from "@/components/domain/ProvenanceBadge";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import {
  getBankStats,
  getBankSummary,
  listBankRequests,
  bankAcceptRequest,
  subscribeToBankIncoming,
} from "@/services/api";
import {
  BLOOD_GROUPS,
  COMPONENTS,
  URGENCY,
  classifyStock,
} from "@/lib/constants";
import { formatDateTime, formatRelative, formatUnits } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export default function BankDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [status, setStatus] = useState("loading");
  const [stats, setStats] = useState(null);
  const [bank, setBank] = useState(null);
  const [stock, setStock] = useState({});
  const [incoming, setIncoming] = useState([]);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    if (!user?.bankId) return;
    setStatus("loading");
    try {
      const [s, sum, inc] = await Promise.all([
        getBankStats(user.bankId),
        getBankSummary(user.bankId),
        listBankRequests(user.bankId, "incoming"),
      ]);
      setStats(s);
      setBank(sum.bank);
      setStock(sum.stock);
      setIncoming(inc);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [user?.bankId]);

  useEffect(() => {
    load();
  }, [load]);

  // ── Critical alert sound: beep on new incoming Critical, repeat ×3 max ──
  const critTimerRef = useRef(null);
  const critCountRef = useRef(0);
  useEffect(() => {
    const off = subscribeToBankIncoming((req) => {
      if (req?.urgency !== "Critical") return;
      if (sessionStorage.getItem("bl_sound_alerts") !== "on") return;
      // Clear any prior repeat cycle
      if (critTimerRef.current) clearInterval(critTimerRef.current);
      critCountRef.current = 0;
      playTwoToneBeep();
      critCountRef.current = 1;
      critTimerRef.current = setInterval(() => {
        if (critCountRef.current >= 3 || sessionStorage.getItem("bl_sound_alerts") !== "on") {
          clearInterval(critTimerRef.current);
          critTimerRef.current = null;
          return;
        }
        playTwoToneBeep();
        critCountRef.current += 1;
      }, 20000);
      load(); // refresh incoming list
    });
    return () => {
      off();
      if (critTimerRef.current) clearInterval(critTimerRef.current);
    };
  }, [load]);

  // Stop repeating sound when user acknowledges (accepts a request)
  function stopCriticalSound() {
    if (critTimerRef.current) { clearInterval(critTimerRef.current); critTimerRef.current = null; }
    critCountRef.current = 0;
  }

  async function onAccept(req) {
    setBusyId(req.id);
    stopCriticalSound();
    try {
      await bankAcceptRequest(user.bankId, bank.name, req.id);
      toast.success("Units reserved.");
      await load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusyId(null);
    }
  }

  if (status === "loading") {
    return (
      <Shell>
        <PageContainer>
          <BLSkeleton className="h-8 w-80 mb-2" />
          <BLSkeleton className="h-4 w-40 mb-6" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <BLCard key={i}>
                <BLSkeleton className="h-8 w-20 mb-2" />
                <BLSkeleton className="h-4 w-28" />
              </BLCard>
            ))}
          </div>
        </PageContainer>
      </Shell>
    );
  }
  if (status === "error") {
    return (
      <Shell>
        <PageContainer>
          <BLCard>
            <ErrorState message="We could not load the dashboard." onRetry={load} />
          </BLCard>
        </PageContainer>
      </Shell>
    );
  }

  return (
    <Shell>
      <PageContainer>
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div>
            <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
              {bank?.name || user?.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-[13px] text-[var(--bl-text-secondary)]">
              <span>{bank?.city}</span>
              <span>·</span>
              <FreshnessLabel
                updatedAt={bank?.lastStockUpdateAt}
                label="Stock last updated"
                data-testid="bank-freshness"
              />
            </div>
          </div>
          <div className="sm:w-auto w-full">
            <BLButton
              leftIcon={Plus}
              fullWidth
              className="sm:!w-auto"
              onClick={() => navigate("/bank/inventory?add=1")}
              data-testid="bank-add-units"
            >
              Add blood units
            </BLButton>
          </div>
        </div>

        {/* Summary cards */}
        <section className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <SummaryCard
            to="/bank/inventory?status=AVAILABLE"
            label="Available units"
            value={stats.available}
            testId="bank-summary-available"
          />
          <SummaryCard
            to="/bank/inventory?status=RESERVED"
            label="Reserved units"
            value={stats.reserved}
            testId="bank-summary-reserved"
          />
          <SummaryCard
            to="/bank/inventory?expiring=1"
            label="Expiring within 5 days"
            value={<span style={{ color: "var(--bl-urgent-fg)" }}>{stats.expiringSoon}</span>}
            extra={<BLBadge variant="expiring">Expiring</BLBadge>}
            testId="bank-summary-expiring"
          />
          <SummaryCard
            to="/bank/requests?tab=incoming"
            label="Incoming requests"
            value={<span style={{ color: "var(--bl-drop)" }}>{stats.incoming}</span>}
            testId="bank-summary-incoming"
          />
        </section>

        {/* Two columns */}
        <section className="mt-10 grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3">
            <h2 className="text-[20px] leading-7 font-medium mb-4">
              Incoming requests
            </h2>
            {incoming.length === 0 ? (
              <BLCard>
                <EmptyState icon={Inbox} message="No incoming requests right now." />
              </BLCard>
            ) : (
              <div className="flex flex-col gap-3">
                {sortIncoming(incoming).map((r) => (
                  <IncomingCard
                    key={r.id}
                    request={r}
                    onAccept={() => onAccept(r)}
                    bankAvailable={stock[r.bloodGroup] || 0}
                    busy={busyId === r.id}
                  />
                ))}
              </div>
            )}
          </div>
          <aside className="lg:col-span-2">
            <h2 className="text-[20px] leading-7 font-medium mb-4 flex items-center gap-2">
              Stock by blood group <SimulatedInventoryBadge />
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-2">
              {BLOOD_GROUPS.map((g) => {
                const n = stock[g] || 0;
                const klass = classifyStock(n);
                return (
                  <StockTile key={g} group={g} units={n} klass={klass} />
                );
              })}
            </div>
            <h3 className="mt-6 text-base font-medium">Expiring soon</h3>
            <div className="mt-2 flex flex-col gap-2">
              {stats.expiringList.length === 0 ? (
                <p className="text-sm text-[var(--bl-text-secondary)]">
                  Nothing expiring in the next 5 days.
                </p>
              ) : (
                stats.expiringList.map((b) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-[10px] border border-[var(--bl-border)] text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {b.bloodGroup} · {COMPONENTS[b.component] || b.component}
                      </span>
                      <ExpiryText expiresOn={b.expiresOn} />
                    </div>
                    <div className="text-[13px] text-[var(--bl-text-secondary)]">
                      Bag {b.id.slice(-6).toUpperCase()}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="mt-3">
              <Link
                to="/bank/inventory?expiring=1"
                className="text-[13px] text-[var(--bl-primary)] hover:underline"
                data-testid="bank-view-all-expiring"
              >
                View all
              </Link>
            </div>
          </aside>
        </section>
      </PageContainer>
    </Shell>
  );
}

function sortIncoming(list) {
  const w = { [URGENCY.CRITICAL]: 0, [URGENCY.URGENT]: 1, [URGENCY.STANDARD]: 2 };
  return [...list].sort((a, b) => {
    const dw = w[a.urgency] - w[b.urgency];
    if (dw !== 0) return dw;
    return new Date(a.acceptDeadline) - new Date(b.acceptDeadline);
  });
}

function IncomingCard({ request, onAccept, bankAvailable, busy }) {
  const critical = request.urgency === URGENCY.CRITICAL;
  const expired = new Date(request.acceptDeadline).getTime() <= Date.now();
  const enough = bankAvailable >= request.units;
  return (
    <article
      className={cn(
        "bg-[var(--bl-surface)] border border-[var(--bl-border)] p-4 sm:p-5 bl-transition",
        critical ? "bl-critical-card" : "rounded-[12px]",
        expired && "opacity-60",
      )}
      style={{ boxShadow: "var(--bl-shadow)" }}
      data-testid={`incoming-card-${request.id}`}
    >
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-[140px]">
          <div className="text-[24px] leading-7 font-medium">
            {request.bloodGroup}
          </div>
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
            {expired ? <BLBadge variant="neutral">Expired</BLBadge> : null}
            {critical && !expired ? (
              <span className="inline-flex items-center gap-1 text-[13px] text-[var(--bl-text-secondary)]">
                Deadline:{" "}
                <CountdownTimer deadline={request.acceptDeadline} />
              </span>
            ) : null}
          </div>
          <div className="mt-2 text-sm">Hospital #{request.hospitalId.slice(-4)}</div>
          <div className="text-[13px] text-[var(--bl-text-secondary)]">
            Created {formatRelative(request.createdAt)}
          </div>
        </div>
      </div>
      {!expired ? (
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
          <BLButton
            variant="ghost"
            disabled={busy}
            onClick={() => {}}
            data-testid={`incoming-decline-${request.id}`}
          >
            Decline
          </BLButton>
          <BLButton
            disabled={!enough || busy}
            loading={busy}
            onClick={onAccept}
            data-testid={`incoming-accept-${request.id}`}
          >
            Accept request
          </BLButton>
          {!enough ? (
            <p className="text-[13px] text-[var(--bl-critical-fg)] sm:ml-2">
              Not enough units available.
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function StockTile({ group, units, klass }) {
  const label = klass === "healthy" ? "Healthy" : klass === "low" ? "Low" : "Shortage";
  return (
    <div
      className="p-3 rounded-[10px] text-center"
      style={{ backgroundColor: "var(--bl-page)" }}
      data-testid={`stock-tile-${group}`}
    >
      <div className="text-[13px] font-medium">{group}</div>
      <div className="mt-0.5 text-[22px] leading-8 font-medium">{units}</div>
      <div className="mt-1">
        <BLBadge variant={klass}>{label}</BLBadge>
      </div>
    </div>
  );
}

function ExpiryText({ expiresOn }) {
  const diffDays = Math.ceil(
    (new Date(expiresOn).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
  );
  const color =
    diffDays <= 0
      ? "var(--bl-critical-fg)"
      : diffDays <= 5
        ? "var(--bl-urgent-fg)"
        : "var(--bl-text-secondary)";
  const text =
    diffDays <= 0
      ? "Expired"
      : diffDays === 1
        ? "Expires in 1 day"
        : `Expires in ${diffDays} days`;
  return (
    <span className="text-[13px]" style={{ color }}>
      {text}
    </span>
  );
}

function SummaryCard({ to, label, value, extra, testId }) {
  return (
    <Link to={to} className="block">
      <BLCard className="hover:bg-[var(--bl-rose-tint)] bl-transition" data-testid={testId}>
        <div className="text-[28px] leading-9 font-medium">{value}</div>
        <div className="mt-1 flex items-center gap-2 text-[13px] text-[var(--bl-text-secondary)]">
          <span>{label}</span>
          {extra}
        </div>
      </BLCard>
    </Link>
  );
}

function Shell({ children }) {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">{children}</main>
      <Footer />
    </div>
  );
}
