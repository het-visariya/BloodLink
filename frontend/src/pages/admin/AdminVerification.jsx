import React, { useCallback, useEffect, useState } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLSkeleton from "@/components/ui/BLSkeleton";
import BLModal from "@/components/ui/BLModal";
import BLTextarea from "@/components/ui/BLTextarea";
import EmptyState from "@/components/ui/EmptyState";
import { listPendingVerifications, approveUser, rejectUser } from "@/services/api";
import { useToast } from "@/components/ui/BLToast";
import { ROLE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/formatters";

export default function AdminVerification() {
  const toast = useToast();
  const [status, setStatus] = useState("loading");
  const [rows, setRows] = useState([]);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const xs = await listPendingVerifications();
      setRows(xs);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function approve(row) {
    setBusy(true);
    try {
      await approveUser(row.id);
      toast.success(`Approved ${row.name}.`);
      setRows((xs) => xs.filter((x) => x.id !== row.id));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function reject() {
    if (!rejecting) return;
    setBusy(true);
    try {
      await rejectUser(rejecting.id);
      toast.success(`Rejected ${rejecting.name}.`);
      setRows((xs) => xs.filter((x) => x.id !== rejecting.id));
      setRejecting(null);
      setReason("");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
            Verification queue
          </h1>
          <div className="mt-6">
            {status === "loading" ? (
              <BLSkeleton className="h-40 w-full rounded-[12px]" />
            ) : status === "error" ? (
              <BLCard>
                <p className="text-sm text-[var(--bl-critical-fg)]">
                  We could not load pending verifications.
                </p>
              </BLCard>
            ) : rows.length === 0 ? (
              <BLCard>
                <EmptyState message="No pending verifications." />
              </BLCard>
            ) : (
              <div
                className="bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] overflow-hidden"
                style={{ boxShadow: "var(--bl-shadow)" }}
              >
                <table className="w-full text-sm">
                  <thead
                    className="text-[13px] text-[var(--bl-text-secondary)] text-left"
                    style={{ backgroundColor: "var(--bl-page)" }}
                  >
                    <tr>
                      <th className="px-4 py-3 font-medium">Name</th>
                      <th className="px-4 py-3 font-medium">Role</th>
                      <th className="px-4 py-3 font-medium">City</th>
                      <th className="px-4 py-3 font-medium">Submitted</th>
                      <th className="px-4 py-3 font-medium text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr
                        key={r.id}
                        className="border-t border-[var(--bl-border)]"
                      >
                        <td className="px-4 py-3 font-medium">{r.name}</td>
                        <td className="px-4 py-3">
                          <BLBadge variant="neutral">
                            {ROLE_LABELS[r.role] || r.role}
                          </BLBadge>
                        </td>
                        <td className="px-4 py-3 text-[var(--bl-text-secondary)]">
                          {r.city || "—"}
                        </td>
                        <td className="px-4 py-3 text-[var(--bl-text-secondary)]">
                          {formatDate(r.submittedAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-2">
                            <BLButton
                              variant="secondary"
                              size="sm"
                              onClick={() => setRejecting(r)}
                              data-testid={`verify-reject-${r.id}`}
                            >
                              Reject
                            </BLButton>
                            <BLButton
                              size="sm"
                              onClick={() => approve(r)}
                              loading={busy}
                              data-testid={`verify-approve-${r.id}`}
                            >
                              Approve
                            </BLButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </PageContainer>
      </main>
      <Footer />

      <BLModal
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title="Reject this account?"
        confirmDestructive
        data-testid="verify-reject-modal"
        footer={
          <>
            <BLButton variant="ghost" onClick={() => setRejecting(null)}>
              Cancel
            </BLButton>
            <BLButton
              variant="danger"
              loading={busy}
              disabled={reason.trim().length < 3}
              onClick={reject}
              data-testid="verify-reject-confirm"
            >
              Reject
            </BLButton>
          </>
        }
      >
        <BLTextarea
          label="Reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          data-testid="verify-reject-reason"
        />
      </BLModal>
    </div>
  );
}
