import React, { useCallback, useEffect, useMemo, useState } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLBadge from "@/components/ui/BLBadge";
import BLSelect from "@/components/ui/BLSelect";
import BLInput from "@/components/ui/BLInput";
import BLSkeleton from "@/components/ui/BLSkeleton";
import EmptyState from "@/components/ui/EmptyState";
import { listAdminUsers } from "@/services/api";
import { CITIES, ROLES, ROLE_LABELS } from "@/lib/constants";

const PAGE_SIZE = 15;

export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [status, setStatus] = useState("loading");
  const [role, setRole] = useState("");
  const [city, setCity] = useState("");
  const [verified, setVerified] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const xs = await listAdminUsers({
        role: role || undefined,
        city: city || undefined,
        status: verified || undefined,
      });
      setUsers(xs);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [role, city, verified]);
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => setPage(1), [role, city, verified, search]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q),
    );
  }, [users, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
            Users
          </h1>
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-4 gap-3">
            <BLInput
              label="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name or email"
              data-testid="users-search"
            />
            <BLSelect
              label="Role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Any role"
              options={Object.values(ROLES).map((r) => ({
                value: r,
                label: ROLE_LABELS[r],
              }))}
              data-testid="users-role"
            />
            <BLSelect
              label="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Any city"
              options={CITIES}
              data-testid="users-city"
            />
            <BLSelect
              label="Status"
              value={verified}
              onChange={(e) => setVerified(e.target.value)}
              placeholder="Any status"
              options={[
                { value: "verified", label: "Verified" },
                { value: "pending", label: "Pending" },
              ]}
              data-testid="users-status"
            />
          </div>

          <div className="mt-6">
            {status === "loading" ? (
              <BLSkeleton className="h-40 w-full rounded-[12px]" />
            ) : status === "error" ? (
              <BLCard>
                <p className="text-sm text-[var(--bl-critical-fg)]">
                  We could not load users.
                </p>
              </BLCard>
            ) : filtered.length === 0 ? (
              <BLCard>
                <EmptyState message="No users match your filters." />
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
                      <th className="px-4 py-3 font-medium">Email</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((u) => (
                      <tr key={u.id} className="border-t border-[var(--bl-border)]">
                        <td className="px-4 py-3 font-medium">{u.name}</td>
                        <td className="px-4 py-3">
                          <BLBadge variant="neutral">
                            {ROLE_LABELS[u.role] || u.role}
                          </BLBadge>
                        </td>
                        <td className="px-4 py-3 text-[var(--bl-text-secondary)]">
                          {u.city || "—"}
                        </td>
                        <td className="px-4 py-3 text-[var(--bl-text-secondary)]">
                          {u.email}
                        </td>
                        <td className="px-4 py-3">
                          <BLBadge variant={u.verified ? "healthy" : "urgent"}>
                            {u.verified ? "Verified" : "Pending"}
                          </BLBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {filtered.length > PAGE_SIZE ? (
            <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[13px] text-[var(--bl-text-secondary)]">
                Showing {(page - 1) * PAGE_SIZE + 1} to{" "}
                {Math.min(filtered.length, page * PAGE_SIZE)} of {filtered.length}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="h-9 px-3 rounded-[8px] border border-[var(--bl-border)] text-sm disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="h-9 px-3 rounded-[8px] border border-[var(--bl-border)] text-sm disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </PageContainer>
      </main>
      <Footer />
    </div>
  );
}
