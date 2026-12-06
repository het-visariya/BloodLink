import React, { useCallback, useEffect, useState } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLSkeleton from "@/components/ui/BLSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import { listNotifications, markAllNotificationsRead } from "@/services/api";
import { formatRelative } from "@/lib/formatters";

const PAGE_SIZE = 20;

export default function NotificationsPage() {
  const [status, setStatus] = useState("loading");
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const xs = await listNotifications();
      setItems(xs);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const unread = items.some((n) => !n.read);
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const pageRows = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function onMarkAll() {
    await markAllNotificationsRead();
    setItems((xs) => xs.map((n) => ({ ...n, read: true })));
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
              Notifications
            </h1>
            {unread ? (
              <BLButton variant="ghost" onClick={onMarkAll} data-testid="notifications-page-mark-all">
                Mark all as read
              </BLButton>
            ) : null}
          </div>
          <div className="mt-6">
            {status === "loading" ? (
              <BLSkeleton className="h-40 w-full rounded-[12px]" />
            ) : status === "error" ? (
              <BLCard>
                <ErrorState message="We could not load notifications." onRetry={load} />
              </BLCard>
            ) : items.length === 0 ? (
              <BLCard>
                <EmptyState message="You are all caught up." />
              </BLCard>
            ) : (
              <BLCard className="p-0">
                <ul className="divide-y divide-[var(--bl-border)]">
                  {pageRows.map((n) => (
                    <li key={n.id} className="flex items-start gap-3 px-4 py-3">
                      <span
                        className="mt-1 h-2 w-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: n.read ? "transparent" : "var(--bl-drop)",
                        }}
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm">{n.text}</p>
                        <p className="text-[13px] text-[var(--bl-text-secondary)]">
                          {formatRelative(n.at)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </BLCard>
            )}
          </div>
          {items.length > PAGE_SIZE ? (
            <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[13px] text-[var(--bl-text-secondary)]">
                Showing {(page - 1) * PAGE_SIZE + 1} to{" "}
                {Math.min(items.length, page * PAGE_SIZE)} of {items.length}
              </p>
              <div className="flex gap-2">
                <BLButton
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </BLButton>
                <BLButton
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </BLButton>
              </div>
            </div>
          ) : null}
        </PageContainer>
      </main>
      <Footer />
    </div>
  );
}
