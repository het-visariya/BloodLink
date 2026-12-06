import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import BloodLinkLogo from "@/components/domain/BloodLinkLogo";
import BLButton from "@/components/ui/BLButton";
import BLInput from "@/components/ui/BLInput";
import BLChipGroup from "@/components/ui/BLChipGroup";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import { DEMO_ACCOUNTS, ROLES, ROLE_HOME_PATH, ROLE_LABELS } from "@/lib/constants";

const ROLE_OPTIONS = [
  { value: ROLES.HOSPITAL, label: ROLE_LABELS.hospital },
  { value: ROLES.BANK, label: ROLE_LABELS.bank },
  { value: ROLES.DONOR, label: ROLE_LABELS.donor },
  { value: ROLES.ADMIN, label: ROLE_LABELS.admin },
];

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());
}

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const toast = useToast();

  const search = new URLSearchParams(location.search);
  const presetRole = location.state?.role || search.get("role") || ROLES.HOSPITAL;
  const fromPath = search.get("from");

  const [role, setRole] = useState(presetRole);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [credError, setCredError] = useState("");
  const [loading, setLoading] = useState(false);

  const emailRef = useRef(null);
  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  const errors = useMemo(() => {
    const e = {};
    if (!email) e.email = "Enter your email address.";
    else if (!isEmail(email)) e.email = "Enter a valid email address.";
    if (!password) e.password = "Enter your password.";
    return e;
  }, [email, password]);

  async function tryLogin(explicit) {
    setShowErrors(true);
    setCredError("");
    const payload = explicit || { email, password, role };
    if (!explicit) {
      if (errors.email || errors.password) return;
    }
    setLoading(true);
    try {
      const user = await login(payload);
      toast.success(`Signed in as ${ROLE_LABELS[user.role]}.`);
      navigate(fromPath || ROLE_HOME_PATH[user.role]);
    } catch (err) {
      setCredError(err.message || "Email or password is incorrect.");
    } finally {
      setLoading(false);
    }
  }

  function useDemoAccount() {
    const demo = DEMO_ACCOUNTS[role];
    setEmail(demo.email);
    setPassword(demo.password);
    tryLogin({ email: demo.email, password: demo.password, role });
  }

  function onSubmit(e) {
    e.preventDefault();
    tryLogin();
  }

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center py-12 px-4"
      style={{ backgroundColor: "var(--bl-page)" }}
    >
      <div
        className="w-full max-w-[420px] bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] p-6 sm:p-8"
        style={{ boxShadow: "var(--bl-shadow)" }}
      >
        <div className="flex flex-col items-center text-center">
          <Link to="/" aria-label="BloodLink home">
            <BloodLinkLogo size="lg" />
          </Link>
          <h1 className="mt-5 text-[24px] leading-8 font-medium text-[var(--bl-text-primary)]">
            Welcome back
          </h1>
          <p className="mt-1 text-sm text-[var(--bl-text-secondary)]">
            Log in to continue
          </p>
        </div>

        <div className="mt-6">
          <p className="text-[13px] font-medium text-[var(--bl-text-primary)] mb-2">
            I am a
          </p>
          <BLChipGroup
            ariaLabel="Role"
            options={ROLE_OPTIONS}
            value={role}
            onChange={setRole}
            data-testid="login-role-chips"
          />
        </div>

        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
          <BLInput
            ref={emailRef}
            label="Email"
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
            forceShowError={showErrors}
            data-testid="login-email"
          />
          <BLInput
            label="Password"
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
            forceShowError={showErrors}
            data-testid="login-password"
          />

          {credError ? (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-[10px] border"
              style={{
                backgroundColor: "var(--bl-critical-bg)",
                borderColor: "var(--bl-critical-fg)",
                color: "var(--bl-critical-fg)",
              }}
              data-testid="login-cred-error"
            >
              <AlertCircle className="h-5 w-5 shrink-0" strokeWidth={1.5} />
              <span className="text-sm">{credError}</span>
            </div>
          ) : null}

          <BLButton
            type="submit"
            fullWidth
            loading={loading}
            data-testid="login-submit"
          >
            Log in
          </BLButton>
          <BLButton
            variant="secondary"
            fullWidth
            type="button"
            onClick={useDemoAccount}
            disabled={loading}
            data-testid="login-demo"
          >
            Use demo account
          </BLButton>
        </form>

        <p className="mt-5 text-center text-sm text-[var(--bl-text-secondary)]">
          New to BloodLink?{" "}
          <Link
            to="/register"
            className="text-[var(--bl-primary)] hover:underline"
            data-testid="login-register-link"
          >
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
