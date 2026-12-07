import React from "react";
import { Link } from "react-router-dom";
import BloodLinkLogo from "@/components/domain/BloodLinkLogo";
import PageContainer from "@/components/layout/PageContainer";
import { resetDemoData } from "@/services/api";
import { useToast } from "@/components/ui/BLToast";

const PRODUCT_LINKS = [
  { to: "#how-it-works", label: "How it works" },
  { to: "/login", label: "Log in" },
  { to: "/register", label: "Register" },
  { to: "/about-data", label: "About data" },
];

const ROLE_LINKS = [
  { to: "#for-hospitals", label: "Hospitals" },
  { to: "#for-blood-banks", label: "Blood banks" },
  { to: "#for-donors", label: "Donors" },
];

export default function Footer() {
  const toast = useToast();
  return (
    <footer
      className="mt-16 lg:mt-24"
      style={{ backgroundColor: "var(--bl-lavender-tint)" }}
    >
      <PageContainer>
        <div className="py-10 grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2">
            <BloodLinkLogo size="sm" />
            <p className="mt-3 text-sm text-[var(--bl-text-secondary)] max-w-md">
              Connecting hospitals, blood banks and donors.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-medium text-[var(--bl-text-primary)] mb-3">
              Product
            </h3>
            <ul className="flex flex-col gap-2">
              {PRODUCT_LINKS.map((l) =>
                l.to.startsWith("#") ? (
                  <li key={l.label}>
                    <a
                      href={l.to}
                      className="text-sm text-[var(--bl-text-secondary)] hover:text-[var(--bl-primary)] bl-transition"
                    >
                      {l.label}
                    </a>
                  </li>
                ) : (
                  <li key={l.label}>
                    <Link
                      to={l.to}
                      className="text-sm text-[var(--bl-text-secondary)] hover:text-[var(--bl-primary)] bl-transition"
                    >
                      {l.label}
                    </Link>
                  </li>
                ),
              )}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-medium text-[var(--bl-text-primary)] mb-3">
              Roles
            </h3>
            <ul className="flex flex-col gap-2">
              {ROLE_LINKS.map((l) => (
                <li key={l.label}>
                  <a
                    href={l.to}
                    className="text-sm text-[var(--bl-text-secondary)] hover:text-[var(--bl-primary)] bl-transition"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="border-t border-[var(--bl-border)] py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <p className="text-[13px] text-[var(--bl-text-secondary)] max-w-xl">
            Demo uses simulated inventory data. Blood bank locations come from
            the Government of India open data directory. Maps ©{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a> contributors.
            Routing powered by{" "}
            <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline">Geoapify</a>.
            Real-time updates via WebSockets.
          </p>
          <button
            type="button"
            onClick={() => {
              resetDemoData();
              toast.success("Demo data has been reset.");
              setTimeout(() => {
                if (typeof window !== "undefined") window.location.reload();
              }, 400);
            }}
            className="text-sm text-[var(--bl-primary)] px-3 py-2 rounded-[10px] hover:bg-[var(--bl-rose-tint)] bl-transition"
            data-testid="footer-reset-demo"
          >
            Reset demo data
          </button>
        </div>
      </PageContainer>
    </footer>
  );
}
