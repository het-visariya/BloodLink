import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Inbox, Search } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLSelect from "@/components/ui/BLSelect";
import BLBadge from "@/components/ui/BLBadge";
import BLSkeleton from "@/components/ui/BLSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import { useAuth } from "@/hooks/useAuth";
import { listRequests, getBankSummary } from "@/services/api";
import {
  COMPONENTS,
  REQUEST_STATUS,
  STATUS_LABELS,
  URGENCY,
} from "@/lib/constants";
import { formatDateTime, formatRelative, formatUnits } from "@/lib/formatters";

const URGENCY_VARIANT = {
  [URGENCY.CRITICAL]: "critical",
  [URGENCY.URGENT]: "urgent",
  [URGENCY.STANDARD]: "standard",
};

const STATUS_VARIANT = {
  [REQUEST_STATUS.REQUESTED]: "info",
  [REQUEST_STATUS.MATCHED_NOTIFIED]: "info",
  [REQUEST_STATUS.ACCEPTED_RESERVED]: "healthy",
  [REQUEST_STATUS.DISPATCHED]: "healthy",
  [REQUEST_STATUS.FULFILLED]: "healthy",
  [REQUEST_STATUS.CANCELLED]: "neutral",
};

const PAGE_SIZE = 10;

export default function MyRequests() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [status, setStatus] = useState("loading");
  const [all, setAll] = useState([]);
  const [bankById, setBankById] = useState({});

  const [search, setSearch] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [fUrgency, setFUrgency] = useState("");
  const [fDate, setFDate] = useState("all");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const data = await listRequests({ hospitalId: user?.id });
      setAll(data);
      // Pre-load distinct bank names
      const bankIds = [...new Set(data.map((r) => r.assignedBankId).filter(Boolean))];
      const byId = {};
      await Promise.all(
        bankIds.map(async (id) => {
          try {
            const b = await getBankSummary(id);
            byId[id] = b.bank.name;
          } catch {
            // ignore
          }
        }),
      );
      setBankById(byId);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [user?.id]);

  useEffect(() => {
    if (user?.id) load();
  }, [user?.id, load]);

  // Reset to page 1 when filters change.
  useEffect(() => {
    setPage(1);
  }, [search, fStatus, fUrgency, fDate]);

  const filtersActive = Boolean(
    search || fStatus || fUrgency || (fDate && fDate !== "all"),
  );

  const filtered = useMemo(() => {
    const sinceDays = fDate === "7" ? 7 : fDate === "30" ? 30 : null;
    const since = sinceDays
      ? Date.now() - sinceDays * 24 * 60 * 60 * 1000
      : null;
    const q = search.trim().toLowerCase();
    return all
      .filter((r) => {
        if (fStatus && r.status !== fStatus) return false;
        if (fUrgency && r.urgency !== fUrgency) return false;
        if (since && new Date(r.createdAt).getTime() < since) return false;
        if (!q) return true;
        const bankName = r.assignedBankId ? bankById[r.assignedBankId] || "" : "";
        return (
          r.bloodGroup.toLowerCase().includes(q) ||
          bankName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [all, bankById, search, fStatus, fUrgency, fDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const rangeFrom = filtered.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeTo = Math.min(filtered.length, page * PAGE_SIZE);

  function clearFilters() {
    setSearch("");
    setFStatus("");
    setFUrgency("");
    setFDate("all");
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
            My requests
          </h1>

          {/* Toolbar */}
          <div className="mt-6 flex flex-col lg:flex-row lg:items-end gap-3">
            <div className="flex-1 min-w-0">
              <label className="text-[13px] text-[var(--bl-text-secondary)] mb-1 block">
                Search
              </label>
              <div className="relative">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--bl-text-secondary)]"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by blood group or bank"
                  className="h-11 w-full rounded-[10px] bg-[var(--bl-surface)] border border-[var(--bl-border)] pl-9 pr-3 text-sm text-[var(--bl-text-primary)] bl-transition focus:outline-none focus:border-[var(--bl-primary)]"
                  data-testid="my-requests-search"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 lg:gap-3 lg:flex lg:items-end">
              <BLSelect
                label="Status"
                value={fStatus}
                onChange={(e) => setFStatus(e.target.value)}
                placeholder="Any status"
                options={Object.entries(STATUS_LABELS).map(([v, l]) => ({
                  value: v,
                  label: l,
                }))}
                data-testid="my-requests-status"
              />
              <BLSelect
                label="Urgency"
                value={fUrgency}
                onChange={(e) => setFUrgency(e.target.value)}
                placeholder="Any urgency"
                options={Object.values(URGENCY).map((u) => ({ value: u, label: u }))}
                data-testid="my-requests-urgency"
              />
              <BLSelect
                label="Date range"
                value={fDate}
                onChange={(e) => setFDate(e.target.value)}
                options={[
                  { value: "all", label: "All time" },
                  { value: "7", label: "Last 7 days" },
                  { value: "30", label: "Last 30 days" },
                ]}
                data-testid="my-requests-date"
              />
            </div>
            {filtersActive ? (
              <div>
                <BLButton
                  variant="ghost"
                  onClick={clearFilters}
                  data-testid="my-requests-clear"
                >
                  Clear filters
                </BLButton>
              </div>
            ) : null}
          </div>

          {/* Results */}
          <div className="mt-6">
            {status === "loading" ? (
              <BLCard>
                <BLSkeleton className="h-10 w-full mb-3" />
                <BLSkeleton className="h-10 w-full mb-3" />
                <BLSkeleton className="h-10 w-full" />
              </BLCard>
            ) : status === "error" ? (
              <BLCard>
                <ErrorState
                  message="We could not load your requests."
                  onRetry={load}
                />
              </BLCard>
            ) : filtered.length === 0 && filtersActive ? (
              <BLCard>
                <EmptyState
                  icon={Inbox}
                  message="No requests match your filters."
                  actionLabel="Clear filters"
                  onAction={clearFilters}
                  data-testid="my-requests-empty-filtered"
                />
              </BLCard>
            ) : filtered.length === 0 ? (
              <BLCard>
                <EmptyState
                  icon={Inbox}
                  message="You have no requests yet."
                  actionLabel="Raise a blood request"
                  onAction={() => navigate("/hospital/new")}
                  data-testid="my-requests-empty"
                />
              </BLCard>
            ) : (
              <>
                {/* Desktop table */}
                <div
                  className="hidden lg:block bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] overflow-hidden"
                  style={{ boxShadow: "var(--bl-shadow)" }}
                  data-testid="my-requests-table"
                >
                  <table className="w-full text-sm">
                    <thead
                      className="text-[13px] text-[var(--bl-text-secondary)] text-left"
                      style={{ backgroundColor: "var(--bl-page)" }}
                    >
                      <tr>
                        <th className="px-4 py-3 font-medium">Blood group</th>
                        <th className="px-4 py-3 font-medium">Component</th>
                        <th className="px-4 py-3 font-medium">Units</th>
                        <th className="px-4 py-3 font-medium">Urgency</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Bank</th>
                        <th className="px-4 py-3 font-medium">Created</th>
                        <th className="px-4 py-3 font-medium"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((r) => (
                        <tr
                          key={r.id}
                          className="border-t border-[var(--bl-border)] hover:bg-[var(--bl-rose-tint)] bl-transition cursor-pointer"
                          onClick={() => navigate(`/hospital/request/${r.id}`)}
                          data-testid={`my-requests-row-${r.id}`}
                        >
                          <td className="px-4 py-3 font-medium">{r.bloodGroup}</td>
                          <td className="px-4 py-3">
                            {COMPONENTS[r.component] || r.component}
                          </td>
                          <td className="px-4 py-3">{formatUnits(r.units)}</td>
                          <td className="px-4 py-3">
                            <BLBadge variant={URGENCY_VARIANT[r.urgency] || "neutral"}>
                              {r.urgency}
                            </BLBadge>
                          </td>
                          <td className="px-4 py-3">
                            <BLBadge variant={STATUS_VARIANT[r.status] || "neutral"}>
                              {STATUS_LABELS[r.status] || r.status}
                            </BLBadge>
                          </td>
                          <td className="px-4 py-3 text-[var(--bl-text-secondary)]">
                            {r.assignedBankId
                              ? bankById[r.assignedBankId] || "—"
                              : "—"}
                          </td>
                          <td className="px-4 py-3 text-[var(--bl-text-secondary)]">
                            {formatDateTime(r.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <BLButton
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/hospital/request/${r.id}`);
                              }}
                              data-testid={`my-requests-view-${r.id}`}
                            >
                              View
                            </BLButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="lg:hidden flex flex-col gap-3">
                  {pageRows.map((r) => (
                    <BLCard
                      key={r.id}
                      as="button"
                      className="text-left w-full"
                      onClick={() => navigate(`/hospital/request/${r.id}`)}
                      data-testid={`my-requests-card-${r.id}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-base font-medium">
                            {r.bloodGroup} · {COMPONENTS[r.component] || r.component}
                          </div>
                          <div className="text-[13px] text-[var(--bl-text-secondary)]">
                            {formatUnits(r.units)} · {formatRelative(r.createdAt)}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <BLBadge variant={URGENCY_VARIANT[r.urgency] || "neutral"}>
                            {r.urgency}
                          </BLBadge>
                          <BLBadge variant={STATUS_VARIANT[r.status] || "neutral"}>
                            {STATUS_LABELS[r.status] || r.status}
                          </BLBadge>
                        </div>
                      </div>
                      {r.assignedBankId ? (
                        <div className="mt-2 text-[13px] text-[var(--bl-text-secondary)]">
                          {bankById[r.assignedBankId] || "—"}
                        </div>
                      ) : null}
                    </BLCard>
                  ))}
                </div>

                {/* Pagination */}
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <p className="text-[13px] text-[var(--bl-text-secondary)]">
                    Showing {rangeFrom} to {rangeTo} of {filtered.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <BLButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page <= 1}
                      data-testid="my-requests-prev"
                    >
                      Previous
                    </BLButton>
                    <BLButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page >= totalPages}
                      data-testid="my-requests-next"
                    >
                      Next
                    </BLButton>
                  </div>
                </div>
              </>
            )}
          </div>
        </PageContainer>
      </main>
      <Footer />
    </div>
  );
}
