import React from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLBadge from "@/components/ui/BLBadge";
import { useAuth } from "@/hooks/useAuth";
import { ROLE_LABELS } from "@/lib/constants";

/**
 * Role home landing. Keeps the frontend end-to-end usable while deeper
 * dashboards live behind the mock API (ready to light up later).
 */
export default function RoleHome({ role }) {
  const { user } = useAuth();
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-10">
        <PageContainer>
          <div className="flex items-center gap-3 flex-wrap">
            <h1
              className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium"
              data-testid={`${role}-home-title`}
            >
              Welcome, {user?.name || "there"}
            </h1>
            <BLBadge variant="info">{ROLE_LABELS[role]}</BLBadge>
          </div>
          <p className="mt-2 text-[var(--bl-text-secondary)]">
            Your {ROLE_LABELS[role].toLowerCase()} workspace is ready. The next
            screens — raise requests, stock, incoming requests, donor alerts,
            admin controls — plug into the same mock service and will light up
            with live data as they ship.
          </p>
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-3 gap-4">
            <BLCard>
              <h2 className="text-base font-medium">Signed in as</h2>
              <p className="mt-1 text-sm text-[var(--bl-text-secondary)]">
                {user?.email}
              </p>
            </BLCard>
            <BLCard>
              <h2 className="text-base font-medium">Role</h2>
              <p className="mt-1 text-sm text-[var(--bl-text-secondary)]">
                {ROLE_LABELS[role]}
              </p>
            </BLCard>
            <BLCard>
              <h2 className="text-base font-medium">City</h2>
              <p className="mt-1 text-sm text-[var(--bl-text-secondary)]">
                {user?.city || "—"}
              </p>
            </BLCard>
          </div>
        </PageContainer>
      </main>
      <Footer />
    </div>
  );
}
