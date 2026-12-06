import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import BloodLinkLogo from "@/components/domain/BloodLinkLogo";
import BLButton from "@/components/ui/BLButton";
import BLInput from "@/components/ui/BLInput";
import BLSelect from "@/components/ui/BLSelect";
import BLChipGroup from "@/components/ui/BLChipGroup";
import BloodGroupChips from "@/components/domain/BloodGroupChips";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import { CITIES, ROLES, ROLE_HOME_PATH, ROLE_LABELS } from "@/lib/constants";

const SELF_SIGNUP_ROLES = [
  { value: ROLES.HOSPITAL, label: ROLE_LABELS.hospital },
  { value: ROLES.BANK, label: ROLE_LABELS.bank },
  { value: ROLES.DONOR, label: ROLE_LABELS.donor },
];

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());
}

export default function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();
  const toast = useToast();
  const [role, setRole] = useState(ROLES.HOSPITAL);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    confirm: "",
    // role-specific:
    city: "",
    address: "",
    contactPhone: "",
    licenseNumber: "",
    bloodGroup: "",
    lastDonationOn: "",
    phone: "",
  });
  const [showErrors, setShowErrors] = useState(false);
  const [topError, setTopError] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingName, setPendingName] = useState("");

  function update(patch) {
    setForm((f) => ({ ...f, ...patch }));
  }

  const nameLabel =
    role === ROLES.HOSPITAL
      ? "Hospital name"
      : role === ROLES.BANK
        ? "Blood bank name"
        : "Full name";

  const errors = useMemo(() => {
    const e = {};
    if (!form.name.trim()) e.name = "Enter your name.";
    if (!form.email) e.email = "Enter your email address.";
    else if (!isEmail(form.email)) e.email = "Enter a valid email address.";
    if (!form.password) e.password = "Enter a password.";
    else if (form.password.length < 8)
      e.password = "Password must be at least 8 characters.";
    if (!form.confirm) e.confirm = "Confirm your password.";
    else if (form.password !== form.confirm)
      e.confirm = "Passwords do not match.";

    if (role === ROLES.HOSPITAL || role === ROLES.BANK) {
      if (!form.city) e.city = "Choose a city.";
      if (!form.address.trim()) e.address = "Enter the address.";
      if (!form.contactPhone.trim()) e.contactPhone = "Enter a contact phone.";
    }
    if (role === ROLES.BANK && !form.licenseNumber.trim())
      e.licenseNumber = "Enter the license number.";
    if (role === ROLES.DONOR) {
      if (!form.bloodGroup) e.bloodGroup = "Choose your blood group.";
      if (!form.city) e.city = "Choose a city.";
      if (!form.phone.trim()) e.phone = "Enter your phone number.";
    }
    return e;
  }, [form, role]);

  useEffect(() => {
    // Reset submit errors when role changes (no layout jump though)
    setShowErrors(false);
    setTopError("");
  }, [role]);

  async function onSubmit(e) {
    e.preventDefault();
    setShowErrors(true);
    setTopError("");
    if (Object.keys(errors).length > 0) return;
    setLoading(true);
    try {
      const user = await register({
        role,
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        city: form.city || null,
        address: form.address || null,
        contactPhone: form.contactPhone || null,
        licenseNumber: form.licenseNumber || null,
        bloodGroup: form.bloodGroup || null,
        lastDonationOn: form.lastDonationOn || null,
        phone: form.phone || null,
      });
      toast.success("Account created");
      if (user.verified) {
        navigate(ROLE_HOME_PATH[user.role]);
      } else {
        setPendingName(user.name);
      }
    } catch (err) {
      setTopError(err.message || "We could not create the account.");
    } finally {
      setLoading(false);
    }
  }

  if (pendingName) {
    return (
      <div
        className="min-h-screen w-full flex items-center justify-center py-12 px-4"
        style={{ backgroundColor: "var(--bl-page)" }}
      >
        <div
          className="w-full max-w-[480px] bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] p-6 sm:p-8 text-center"
          style={{ boxShadow: "var(--bl-shadow)" }}
          data-testid="register-pending-card"
        >
          <BloodLinkLogo size="lg" />
          <h1 className="mt-6 text-[24px] leading-8 font-medium">
            Your account is waiting for verification
          </h1>
          <p className="mt-2 text-sm text-[var(--bl-text-secondary)]">
            {pendingName}, we have received your registration. You will be able
            to log in once an admin approves your account.
          </p>
          <div className="mt-6">
            <BLButton fullWidth onClick={() => navigate("/login")} data-testid="register-pending-back">
              Back to login
            </BLButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center py-12 px-4"
      style={{ backgroundColor: "var(--bl-page)" }}
    >
      <div
        className="w-full max-w-[480px] bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] p-6 sm:p-8"
        style={{ boxShadow: "var(--bl-shadow)" }}
      >
        <div className="flex flex-col items-center text-center">
          <Link to="/" aria-label="BloodLink home">
            <BloodLinkLogo size="lg" />
          </Link>
          <h1 className="mt-5 text-[24px] leading-8 font-medium">Create your account</h1>
          <p className="mt-1 text-sm text-[var(--bl-text-secondary)]">
            Help us connect you to the right people.
          </p>
        </div>

        <div className="mt-6">
          <p className="text-[13px] font-medium text-[var(--bl-text-primary)] mb-2">
            I am a
          </p>
          <BLChipGroup
            ariaLabel="Role"
            options={SELF_SIGNUP_ROLES}
            value={role}
            onChange={setRole}
            data-testid="register-role-chips"
          />
        </div>

        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
          <BLInput
            label={nameLabel}
            required
            value={form.name}
            onChange={(e) => update({ name: e.target.value })}
            error={errors.name}
            forceShowError={showErrors}
            data-testid="register-name"
          />
          <BLInput
            label="Email"
            required
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={(e) => update({ email: e.target.value })}
            error={errors.email}
            forceShowError={showErrors}
            data-testid="register-email"
          />
          <BLInput
            label="Password"
            required
            type="password"
            autoComplete="new-password"
            helper="At least 8 characters"
            value={form.password}
            onChange={(e) => update({ password: e.target.value })}
            error={errors.password}
            forceShowError={showErrors}
            data-testid="register-password"
          />
          <BLInput
            label="Confirm password"
            required
            type="password"
            autoComplete="new-password"
            value={form.confirm}
            onChange={(e) => update({ confirm: e.target.value })}
            error={errors.confirm}
            forceShowError={showErrors}
            data-testid="register-confirm"
          />

          {(role === ROLES.HOSPITAL || role === ROLES.BANK) && (
            <>
              <BLSelect
                label="City"
                required
                value={form.city}
                onChange={(e) => update({ city: e.target.value })}
                options={CITIES}
                error={errors.city}
                forceShowError={showErrors}
                data-testid="register-city"
              />
              <BLInput
                label="Address"
                required
                value={form.address}
                onChange={(e) => update({ address: e.target.value })}
                error={errors.address}
                forceShowError={showErrors}
                data-testid="register-address"
              />
              {role === ROLES.BANK && (
                <BLInput
                  label="License number"
                  required
                  value={form.licenseNumber}
                  onChange={(e) => update({ licenseNumber: e.target.value })}
                  error={errors.licenseNumber}
                  forceShowError={showErrors}
                  data-testid="register-license"
                />
              )}
              <BLInput
                label="Contact phone"
                required
                type="tel"
                value={form.contactPhone}
                onChange={(e) => update({ contactPhone: e.target.value })}
                error={errors.contactPhone}
                forceShowError={showErrors}
                data-testid="register-contact-phone"
              />
            </>
          )}

          {role === ROLES.DONOR && (
            <>
              <div>
                <p className="text-[14px] font-medium text-[var(--bl-text-primary)] mb-2">
                  Blood group <span className="text-[var(--bl-text-secondary)] font-normal">(required)</span>
                </p>
                <BloodGroupChips
                  value={form.bloodGroup}
                  onChange={(v) => update({ bloodGroup: v })}
                  data-testid="register-blood-group"
                />
                {showErrors && errors.bloodGroup ? (
                  <p role="alert" className="mt-1 text-[13px] text-[var(--bl-critical-fg)]">
                    {errors.bloodGroup}
                  </p>
                ) : null}
              </div>
              <BLSelect
                label="City"
                required
                value={form.city}
                onChange={(e) => update({ city: e.target.value })}
                options={CITIES}
                error={errors.city}
                forceShowError={showErrors}
                data-testid="register-donor-city"
              />
              <BLInput
                label="Date of last donation"
                type="date"
                value={form.lastDonationOn}
                onChange={(e) => update({ lastDonationOn: e.target.value })}
                data-testid="register-last-donation"
              />
              <BLInput
                label="Phone"
                required
                type="tel"
                helper="Hidden from everyone until you accept a request"
                value={form.phone}
                onChange={(e) => update({ phone: e.target.value })}
                error={errors.phone}
                forceShowError={showErrors}
                data-testid="register-phone"
              />
            </>
          )}

          {topError ? (
            <div
              role="alert"
              className="p-3 rounded-[10px] border text-sm"
              style={{
                backgroundColor: "var(--bl-critical-bg)",
                borderColor: "var(--bl-critical-fg)",
                color: "var(--bl-critical-fg)",
              }}
              data-testid="register-top-error"
            >
              {topError}
            </div>
          ) : null}

          <BLButton
            type="submit"
            fullWidth
            loading={loading}
            data-testid="register-submit"
          >
            Create account
          </BLButton>
        </form>

        <p className="mt-5 text-center text-sm text-[var(--bl-text-secondary)]">
          Already have an account?{" "}
          <Link
            to="/login"
            className="text-[var(--bl-primary)] hover:underline"
            data-testid="register-login-link"
          >
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
