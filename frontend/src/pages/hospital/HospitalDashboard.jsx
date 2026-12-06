import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Droplet } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLSkeleton from "@/components/ui/BLSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import RequestCard from "@/components/domain/RequestCard";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import {
  listRequests,
  getHospitalStats,
  subscribeToRequest,
} from "@/services/api";
import { REQUEST_STATUS, URGENCY, COMPONENTS, STATUS_LABELS } from "@/lib/constants";
import { getGreetingIST } from "@/lib/formatters";

const URGENCY_WEIGHT = {
  [URGENCY.CRITICAL]: 0,
  [URGENCY.URGENT]: 1,
  [URGENCY.STANDARD]: 2,
};

export default function HospitalDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [status, setStatus] = useState("loading"); // loading | ok | error | empty
  const [requests, setRequests] = useState([]);
  const [stats, setStats] = useState(null);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const [all, s] = await Promise.all([
        listRequests({ hospitalId: user?.id }),
        getHospitalStats(user?.id),
      ]);
      setStats(s);
      const active = all.filter(
        (r) =>
          r.status !== REQUEST_STATUS.FULFILLED &&
          r.status !== REQUEST_STATUS.CANCELLED,
      );
      setRequests(active);
      setStatus(active.length === 0 ? "empty" : "ok");
    } catch (e) {
      setStatus("error");
    }
  }, [user?.id]);

  useEffect(() => {
    if (user?.id) load();
  }, [user?.id, load]);

  // Live updates for the visible requests.
  const prevStatusRef = useRef(new Map());
  useEffect(() => {
    const unsubs = requests.map((r) =>
      subscribeToRequest(r.id, (updated) => {
        setRequests((cur) => {
          const idx = cur.findIndex((x) => x.id === updated.id);
          if (idx === -1) return cur;
          const next = [...cur];
          next[idx] = updated;
          // Drop if it's now Fulfilled or Cancelled.
          return next.filter(
            (x) =>
              x.status !== REQUEST_STATUS.FULFILLED &&
              x.status !== REQUEST_STATUS.CANCELLED,
          );
        });
        const prev = prevStatusRef.current.get(updated.id);
        prevStatusRef.current.set(updated.id, updated.status);
        if (prev && prev !== updated.status) {
          if (updated.status === REQUEST_STATUS.ACCEPTED_RESERVED) {
            const bankName =
              updated.statusHistory
                .slice()
                .reverse()
                .find((s) => s.status === REQUEST_STATUS.ACCEPTED_RESERVED)?.by ||
              "a blood bank";
            toast.success(
              `Request for ${updated.bloodGroup} ${(COMPONENTS[updated.component] || updated.component).toLowerCase()}: units reserved by ${bankName}`,
            );
          } else if (
            updated.status === REQUEST_STATUS.DISPATCHED ||
            updated.status === REQUEST_STATUS.FULFILLED
          ) {
            toast.info(
              `Request for ${updated.bloodGroup}: ${STATUS_LABELS[updated.status].toLowerCase()}`,
            );
          }
        }
      }),
    );
    return () => {
      unsubs.forEach((u) => u && u());
    };
  }, [requests, toast]);

  const sorted = useMemo(() => {
    return [...requests].sort((a, b) => {
      const w = URGENCY_WEIGHT[a.urgency] - URGENCY_WEIGHT[b.urgency];
      if (w !== 0) return w;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [requests]);

  const greeting = getGreetingIST();
  const name = user?.name || "there";

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <h1
              className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium"
              data-testid="dashboard-greeting"
            >
              {greeting}, {name}
            </h1>
            <div className="sm:w-auto w-full">
              <BLButton
                leftIcon={Plus}
                onClick={() => navigate("/hospital/new")}
                fullWidth
                className="sm:!w-auto"
                data-testid="dashboard-raise-btn"
              >
                Raise a blood request
              </BLButton>
            </div>
          </div>

          {/* Summary cards */}
          <section className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
            {status === "loading" ? (
              <>
                <SummarySkeleton />
                <SummarySkeleton />
                <SummarySkeleton />
              </>
            ) : stats ? (
              <>
                <SummaryCard
                  label="Active requests"
                  value={stats.active}
                  testId="summary-active"
                />
                <SummaryCard
                  label="Fulfilled this month"
                  value={stats.fulfilledThisMonth}
                  testId="summary-fulfilled"
                />
                <SummaryCard
                  label="Average time to accept"
                  value={
                    stats.avgAcceptMin == null
                      ? "No data yet"
                      : `${stats.avgAcceptMin} min`
                  }
                  testId="summary-accept-time"
                />
              </>
            ) : null}
          </section>

          {/* Active requests list */}
          <section className="mt-10">
            <div className="flex items-center gap-2">
              <h2 className="text-[20px] leading-7 font-medium">
                Active requests
              </h2>
              {status === "ok" ? (
                <span className="text-[13px] text-[var(--bl-text-secondary)]">
                  ({requests.length})
                </span>
              ) : null}
            </div>
            <div className="mt-4">
              {status === "loading" ? (
                <div className="flex flex-col gap-4">
                  <ListSkeleton />
                  <ListSkeleton />
                  <ListSkeleton />
                </div>
              ) : status === "error" ? (
                <BLCard>
                  <ErrorState
                    message="We could not load your requests."
                    onRetry={load}
                    data-testid="dashboard-error"
                  />
                </BLCard>
              ) : status === "empty" ? (
                <BLCard>
                  <EmptyState
                    icon={Droplet}
                    message="No active requests. Raise one when you need blood."
                    actionLabel="Raise a blood request"
                    onAction={() => navigate("/hospital/new")}
                    data-testid="dashboard-empty"
                  />
                </BLCard>
              ) : (
                <div
                  className="flex flex-col gap-4"
                  data-testid="dashboard-request-list"
                >
                  {sorted.map((r) => (
                    <RequestCard key={r.id} request={r} />
                  ))}
                </div>
              )}
            </div>
          </section>
        </PageContainer>
      </main>
      <Footer />
    </div>
  );
}

function SummaryCard({ label, value, testId }) {
  return (
    <BLCard data-testid={testId}>
      <div className="text-[28px] leading-9 font-medium text-[var(--bl-text-primary)]">
        {value}
      </div>
      <div className="mt-1 text-[13px] text-[var(--bl-text-secondary)]">
        {label}
      </div>
    </BLCard>
  );
}

function SummarySkeleton() {
  return (
    <BLCard>
      <BLSkeleton className="h-8 w-20" />
      <BLSkeleton className="h-4 w-32 mt-2" />
    </BLCard>
  );
}

function ListSkeleton() {
  return (
    <BLCard>
      <div className="flex gap-4">
        <BLSkeleton className="h-14 w-24" />
        <div className="flex-1 flex flex-col gap-2">
          <BLSkeleton className="h-4 w-48" />
          <BLSkeleton className="h-4 w-full" />
          <BLSkeleton className="h-4 w-24" />
        </div>
      </div>
    </BLCard>
  );
}
