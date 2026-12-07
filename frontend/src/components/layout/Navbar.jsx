import React, { useEffect, useRef, useState, useCallback } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Menu, X, Volume2, VolumeX } from "lucide-react";
import BloodLinkLogo from "@/components/domain/BloodLinkLogo";
import NotificationsBell from "@/components/domain/NotificationsBell";
import PageContainer from "@/components/layout/PageContainer";
import BLButton from "@/components/ui/BLButton";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import { ROLE_HOME_PATH, ROLE_LABELS } from "@/lib/constants";
import { initialsFromName } from "@/lib/formatters";
import { cn } from "@/lib/utils";

// ── Sound alert system (Web Audio API, no audio files) ──────────────
function playTwoToneBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.35);
    setTimeout(() => ctx.close(), 500);
  } catch { /* AudioContext unavailable */ }
}

function SoundAlertToggle() {
  const [on, setOn] = useState(() => sessionStorage.getItem("bl_sound_alerts") === "on");
  const toggle = () => {
    const next = !on;
    setOn(next);
    sessionStorage.setItem("bl_sound_alerts", next ? "on" : "off");
  };
  return (
    <div className="hidden sm:flex items-center gap-1">
      <button
        type="button"
        onClick={toggle}
        className={cn(
          "flex items-center gap-1 px-2 py-1 rounded-full text-xs bl-transition border",
          on
            ? "border-teal-500/40 text-teal-400 bg-teal-500/10"
            : "border-zinc-700 text-zinc-500 bg-transparent",
        )}
        data-testid="sound-alert-toggle"
        title={on ? "Sound alerts on" : "Sound alerts off"}
      >
        {on ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
        <span>Sound</span>
      </button>
      <button
        type="button"
        onClick={playTwoToneBeep}
        className="text-[10px] text-zinc-500 hover:text-zinc-300 underline"
        data-testid="test-sound-btn"
      >
        Test
      </button>
    </div>
  );
}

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
    { to: "/bank", label: "Dashboard" },
    { to: "/bank/inventory", label: "Inventory" },
    { to: "/bank/requests", label: "Requests" },
    { to: "/bank/surplus", label: "Surplus" },
    { to: "/bank/radar", label: "Radar" },
  ],
  donor: [
    { to: "/donor", label: "Home" },
  ],
  admin: [
    { to: "/admin", label: "Overview" },
    { to: "/admin/map", label: "Map" },
    { to: "/admin/verification", label: "Verification" },
    { to: "/admin/users", label: "Users" },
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
                {user?.role === "bank" && <SoundAlertToggle />}
                <NotificationsBell />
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
export { playTwoToneBeep };
