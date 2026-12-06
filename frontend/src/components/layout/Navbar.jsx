import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Bell, Menu, X } from "lucide-react";
import BloodLinkLogo from "@/components/domain/BloodLinkLogo";
import PageContainer from "@/components/layout/PageContainer";
import BLButton from "@/components/ui/BLButton";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import { ROLE_HOME_PATH, ROLE_LABELS } from "@/lib/constants";
import { initialsFromName } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const PUBLIC_LINKS = [
  { to: "#how-it-works", label: "How it works" },
  { to: "#for-hospitals", label: "For hospitals" },
  { to: "#for-blood-banks", label: "For blood banks" },
  { to: "#for-donors", label: "For donors" },
];

const ROLE_LINKS = {
  hospital: [
    { to: "/hospital", label: "Dashboard" },
    { to: "/hospital/new", label: "New request" },
    { to: "/hospital/requests", label: "My requests" },
  ],
  bank: [
    { to: "/bank", label: "Overview" },
    { to: "/bank/stock", label: "Stock" },
  ],
  donor: [
    { to: "/donor", label: "Overview" },
    { to: "/donor/requests", label: "Nearby requests" },
  ],
  admin: [
    { to: "/admin", label: "Overview" },
    { to: "/admin/verifications", label: "Verifications" },
  ],
};

export default function Navbar({ variant }) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const effectiveVariant = variant || (user ? "role" : "public");

  useEffect(() => {
    function onDoc(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const roleLinks = user ? ROLE_LINKS[user.role] || [] : [];

  async function handleLogout() {
    // Navigate to the public landing FIRST. If we logged out before navigating,
    // RouteGuard would see a null user on the current role route and redirect
    // to /login?from=<role> before our navigate('/') could run.
    navigate("/", { replace: true });
    await logout();
    toast.info("You are logged out.");
  }

  function scrollToId(id) {
    if (typeof window === "undefined") return;
    const el = document.getElementById(id.replace(/^#/, ""));
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <header
      className="sticky top-0 z-40 bg-[var(--bl-surface)] border-b border-[var(--bl-border)]"
      style={{ height: 64 }}
    >
      <PageContainer className="h-full">
        <div className="flex h-full items-center justify-between gap-4">
          <Link to="/" aria-label="BloodLink home" data-testid="nav-logo">
            <BloodLinkLogo size="sm" />
          </Link>

          {/* Desktop middle links */}
          {effectiveVariant === "public" ? (
            <nav className="hidden lg:flex items-center gap-6">
              {PUBLIC_LINKS.map((l) => (
                <button
                  key={l.to}
                  type="button"
                  onClick={() => scrollToId(l.to)}
                  className="text-sm text-[var(--bl-text-primary)] hover:text-[var(--bl-primary)] bl-transition"
                  data-testid={`nav-public-${l.to.replace(/[^a-z]/gi, "-")}`}
                >
                  {l.label}
                </button>
              ))}
            </nav>
          ) : (
            <nav className="hidden lg:flex items-center gap-6">
              {roleLinks.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end
                  className={({ isActive }) =>
                    cn(
                      "text-sm pb-1 border-b-2 bl-transition",
                      isActive
                        ? "text-[var(--bl-primary)] border-[var(--bl-primary)]"
                        : "text-[var(--bl-text-primary)] border-transparent hover:text-[var(--bl-primary)]",
                    )
                  }
                  data-testid={`nav-role-${l.to.replace(/\//g, "-")}`}
                >
                  {l.label}
                </NavLink>
              ))}
            </nav>
          )}

          {/* Right side */}
          <div className="flex items-center gap-2">
            {effectiveVariant === "public" ? (
              <>
                <div className="hidden sm:flex items-center gap-2">
                  <BLButton
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate("/login")}
                    data-testid="nav-login-btn"
                  >
                    Log in
                  </BLButton>
                  <BLButton
                    size="sm"
                    onClick={() => navigate("/register")}
                    data-testid="nav-register-btn"
                  >
                    Get started
                  </BLButton>
                </div>
                <div className="sm:hidden">
                  <BLButton
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate("/login")}
                    data-testid="nav-login-mobile-btn"
                  >
                    Log in
                  </BLButton>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  aria-label="Notifications"
                  className="relative h-10 w-10 rounded-[10px] inline-flex items-center justify-center text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)] bl-transition"
                  data-testid="nav-bell-btn"
                >
                  <Bell className="h-5 w-5" strokeWidth={1.5} />
                  <span
                    className="absolute top-2 right-2 h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--bl-drop)" }}
                    aria-hidden="true"
                  />
                </button>
                <div className="relative" ref={menuRef}>
                  <button
                    type="button"
                    aria-label="Open profile menu"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen((o) => !o)}
                    className="h-10 w-10 rounded-full inline-flex items-center justify-center text-white text-sm font-medium"
                    style={{ backgroundColor: "var(--bl-primary)" }}
                    data-testid="nav-avatar-btn"
                  >
                    {initialsFromName(user?.name)}
                  </button>
                  {menuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-12 w-56 bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] p-1 bl-fade-in"
                      style={{ boxShadow: "var(--bl-shadow)" }}
                      data-testid="nav-avatar-menu"
                    >
                      <div className="px-3 py-2">
                        <div className="text-sm font-medium">{user?.name}</div>
                        <div className="text-[13px] text-[var(--bl-text-secondary)]">
                          {ROLE_LABELS[user?.role]}
                        </div>
                      </div>
                      <div className="h-px bg-[var(--bl-border)] my-1" />
                      <button
                        role="menuitem"
                        type="button"
                        className="w-full text-left text-sm px-3 py-2 rounded-[8px] hover:bg-[var(--bl-rose-tint)] bl-transition"
                        onClick={() => setMenuOpen(false)}
                        data-testid="nav-menu-profile"
                      >
                        Profile
                      </button>
                      <button
                        role="menuitem"
                        type="button"
                        className="w-full text-left text-sm px-3 py-2 rounded-[8px] hover:bg-[var(--bl-rose-tint)] bl-transition"
                        onClick={() => {
                          setMenuOpen(false);
                          navigate("/login");
                        }}
                        data-testid="nav-menu-switch"
                      >
                        Switch demo role
                      </button>
                      <button
                        role="menuitem"
                        type="button"
                        className="w-full text-left text-sm px-3 py-2 rounded-[8px] hover:bg-[var(--bl-rose-tint)] bl-transition text-[var(--bl-critical-fg)]"
                        onClick={handleLogout}
                        data-testid="nav-menu-logout"
                      >
                        Log out
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
            <button
              type="button"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              onClick={() => setMobileOpen((o) => !o)}
              className="lg:hidden h-10 w-10 rounded-[10px] inline-flex items-center justify-center text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)] bl-transition"
              data-testid="nav-mobile-toggle"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </PageContainer>

      {mobileOpen && (
        <div
          className="lg:hidden bg-[var(--bl-surface)] border-b border-[var(--bl-border)]"
          data-testid="nav-mobile-panel"
        >
          <PageContainer>
            <div className="py-2">
              {effectiveVariant === "public"
                ? PUBLIC_LINKS.map((l) => (
                    <button
                      key={l.to}
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        scrollToId(l.to);
                      }}
                      className="w-full text-left h-12 px-2 flex items-center text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)] rounded-[10px] bl-transition"
                    >
                      {l.label}
                    </button>
                  ))
                : roleLinks.map((l) => (
                    <NavLink
                      key={l.to}
                      to={l.to}
                      end
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          "w-full text-left h-12 px-2 flex items-center rounded-[10px] bl-transition",
                          isActive
                            ? "text-[var(--bl-primary)] bg-[var(--bl-rose-tint)]"
                            : "text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)]",
                        )
                      }
                    >
                      {l.label}
                    </NavLink>
                  ))}
              {effectiveVariant === "public" && (
                <div className="py-2">
                  <BLButton
                    fullWidth
                    onClick={() => {
                      setMobileOpen(false);
                      navigate("/register");
                    }}
                    data-testid="nav-register-mobile-btn"
                  >
                    Get started
                  </BLButton>
                </div>
              )}
            </div>
          </PageContainer>
        </div>
      )}
    </header>
  );
}

export { ROLE_HOME_PATH };
