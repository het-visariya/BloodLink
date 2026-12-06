import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Pencil } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLInput from "@/components/ui/BLInput";
import BLTextarea from "@/components/ui/BLTextarea";
import BLChipGroup from "@/components/ui/BLChipGroup";
import BLStepper from "@/components/ui/BLStepper";
import BLModal from "@/components/ui/BLModal";
import BloodGroupChips from "@/components/domain/BloodGroupChips";
import UrgencyCards from "@/components/domain/UrgencyCards";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import { createRequest, updateRequest } from "@/services/api";
import { COMPONENTS, URGENCY } from "@/lib/constants";

const COMPONENT_OPTIONS = Object.entries(COMPONENTS).map(([value, label]) => ({
  value,
  label,
}));

function nowPlus(hours) {
  const d = new Date();
  d.setHours(d.getHours() + hours);
  return d;
}

function tomorrowAt(h, m) {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(h, m, 0, 0);
  return d;
}

function toLocalInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const INITIAL = {
  bloodGroup: "",
  component: "",
  units: 1,
  urgency: URGENCY.STANDARD,
  requiredBy: toLocalInput(tomorrowAt(9, 0)),
  note: "",
};

export default function NewRequest() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const toast = useToast();

  // Edit mode: passed via state when "Edit request" is clicked on the matches page.
  const editing = location.state?.editingRequest || null;

  const [form, setForm] = useState(() => {
    if (!editing) return INITIAL;
    return {
      bloodGroup: editing.bloodGroup || "",
      component: editing.component || "",
      units: editing.units || 1,
      urgency: editing.urgency || URGENCY.STANDARD,
      requiredBy: editing.requiredBy
        ? toLocalInput(new Date(editing.requiredBy))
        : toLocalInput(tomorrowAt(9, 0)),
      note: editing.note || "",
    };
  });
  const initialRef = useRef(form);

  const [showErrors, setShowErrors] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState(user?.address || "");
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressDraft, setAddressDraft] = useState(deliveryAddress);
  const [leaveModal, setLeaveModal] = useState({ open: false, to: null });

  // Required-by behavior per urgency.
  useEffect(() => {
    if (form.urgency === URGENCY.URGENT) {
      setForm((f) => ({ ...f, requiredBy: toLocalInput(nowPlus(4)) }));
    } else if (form.urgency === URGENCY.STANDARD) {
      setForm((f) => ({ ...f, requiredBy: toLocalInput(tomorrowAt(9, 0)) }));
    }
    // Critical: hide the field; keep whatever value is stored.
  }, [form.urgency]);

  const errors = useMemo(() => {
    const e = {};
    if (!form.bloodGroup) e.bloodGroup = "Choose a blood group.";
    if (!form.component) e.component = "Choose a component.";
    if (!form.urgency) e.urgency = "Choose how urgent this is.";
    if (form.urgency !== URGENCY.CRITICAL) {
      if (!form.requiredBy) e.requiredBy = "Choose a time in the future.";
      else if (new Date(form.requiredBy).getTime() <= Date.now())
        e.requiredBy = "Choose a time in the future.";
    }
    return e;
  }, [form]);

  const isDirty = useMemo(() => {
    const a = initialRef.current;
    return (
      a.bloodGroup !== form.bloodGroup ||
      a.component !== form.component ||
      a.units !== form.units ||
      a.urgency !== form.urgency ||
      a.note !== form.note
    );
  }, [form]);

  const bloodGroupRef = useRef(null);
  const componentRef = useRef(null);
  const requiredByRef = useRef(null);

  function focusFirstInvalid(errs) {
    if (errs.bloodGroup) bloodGroupRef.current?.focus?.();
    else if (errs.component) componentRef.current?.focus?.();
    else if (errs.requiredBy) requiredByRef.current?.focus?.();
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (loading) return;
    setShowErrors(true);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalid(errors);
      return;
    }
    setLoading(true);
    try {
      const requiredByISO =
        form.urgency === URGENCY.CRITICAL
          ? new Date().toISOString()
          : new Date(form.requiredBy).toISOString();
      let req;
      if (editing) {
        req = await updateRequest(editing.id, {
          bloodGroup: form.bloodGroup,
          component: form.component,
          units: form.units,
          urgency: form.urgency,
          requiredBy: requiredByISO,
          note: form.note,
          deliveryAddress,
        });
      } else {
        req = await createRequest({
          bloodGroup: form.bloodGroup,
          component: form.component,
          units: form.units,
          urgency: form.urgency,
          requiredBy: requiredByISO,
          note: form.note,
          deliveryAddress,
        });
      }
      navigate(`/hospital/request/${req.id}/matches`);
    } catch (err) {
      toast.error(err.message || "We could not raise the request.");
    } finally {
      setLoading(false);
    }
  }

  function tryLeave(to) {
    if (isDirty) {
      setLeaveModal({ open: true, to });
    } else {
      navigate(to);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <button
            type="button"
            onClick={() => tryLeave("/hospital")}
            className="inline-flex items-center gap-1 text-sm text-[var(--bl-text-secondary)] hover:text-[var(--bl-primary)] bl-transition mb-4"
            data-testid="new-request-back"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
            Back to dashboard
          </button>
          <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium">
            {editing ? "Edit request" : "Raise a blood request"}
          </h1>

          <div className="mt-6 max-w-[640px] mx-auto">
            <BLCard>
              <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
                {/* Blood group */}
                <div>
                  <p className="text-[14px] font-medium mb-2">
                    Blood group{" "}
                    <span className="text-[var(--bl-text-secondary)] font-normal">(required)</span>
                  </p>
                  <div ref={bloodGroupRef} tabIndex={-1}>
                    <BloodGroupChips
                      value={form.bloodGroup}
                      onChange={(v) => setForm((f) => ({ ...f, bloodGroup: v }))}
                      data-testid="new-request-bg"
                    />
                  </div>
                  {showErrors && errors.bloodGroup ? (
                    <p role="alert" className="mt-1 text-[13px] text-[var(--bl-critical-fg)]">
                      {errors.bloodGroup}
                    </p>
                  ) : null}
                </div>

                {/* Component */}
                <div>
                  <p className="text-[14px] font-medium mb-2">
                    Component{" "}
                    <span className="text-[var(--bl-text-secondary)] font-normal">(required)</span>
                  </p>
                  <div ref={componentRef} tabIndex={-1}>
                    <BLChipGroup
                      ariaLabel="Component"
                      options={COMPONENT_OPTIONS}
                      value={form.component}
                      onChange={(v) => setForm((f) => ({ ...f, component: v }))}
                      data-testid="new-request-component"
                    />
                  </div>
                  {showErrors && errors.component ? (
                    <p role="alert" className="mt-1 text-[13px] text-[var(--bl-critical-fg)]">
                      {errors.component}
                    </p>
                  ) : null}
                </div>

                {/* Units */}
                <div>
                  <p className="text-[14px] font-medium mb-2">
                    Units needed{" "}
                    <span className="text-[var(--bl-text-secondary)] font-normal">(required)</span>
                  </p>
                  <BLStepper
                    value={form.units}
                    onChange={(v) => setForm((f) => ({ ...f, units: v }))}
                    data-testid="new-request-units"
                  />
                </div>

                {/* Urgency */}
                <div>
                  <p className="text-[14px] font-medium mb-2">
                    How urgent is this?{" "}
                    <span className="text-[var(--bl-text-secondary)] font-normal">(required)</span>
                  </p>
                  <UrgencyCards
                    value={form.urgency}
                    onChange={(v) => setForm((f) => ({ ...f, urgency: v }))}
                    data-testid="new-request-urgency"
                  />
                  {showErrors && errors.urgency ? (
                    <p role="alert" className="mt-1 text-[13px] text-[var(--bl-critical-fg)]">
                      {errors.urgency}
                    </p>
                  ) : null}
                </div>

                {/* Required by (hidden for Critical) */}
                {form.urgency !== URGENCY.CRITICAL ? (
                  <BLInput
                    ref={requiredByRef}
                    label="Required by"
                    required
                    type="datetime-local"
                    value={form.requiredBy}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, requiredBy: e.target.value }))
                    }
                    error={errors.requiredBy}
                    forceShowError={showErrors}
                    data-testid="new-request-required-by"
                  />
                ) : null}

                {/* Patient note */}
                <BLTextarea
                  label="Patient note"
                  maxLength={200}
                  helper="Do not enter patient names or ID numbers."
                  value={form.note}
                  onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                  data-testid="new-request-note"
                />

                {/* Delivery location */}
                <div>
                  <p className="text-[14px] font-medium mb-2">Delivery location</p>
                  <div className="flex items-start justify-between gap-3 p-3 rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-page)]">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{user?.name}</div>
                      <div className="text-[13px] text-[var(--bl-text-secondary)] break-words">
                        {deliveryAddress || "No address on file"}
                      </div>
                    </div>
                    <BLButton
                      variant="ghost"
                      size="sm"
                      leftIcon={Pencil}
                      onClick={() => {
                        setAddressDraft(deliveryAddress);
                        setAddressModalOpen(true);
                      }}
                      type="button"
                      data-testid="new-request-change-address"
                    >
                      Change
                    </BLButton>
                  </div>
                </div>

                {/* Critical notice */}
                {form.urgency === URGENCY.CRITICAL ? (
                  <div
                    className="p-3 rounded-[10px] text-sm text-[var(--bl-text-primary)]"
                    style={{ backgroundColor: "var(--bl-lavender-tint)" }}
                    data-testid="new-request-critical-notice"
                  >
                    Critical requests alert the top 3 matching banks right away.
                    If no bank accepts in time, nearby verified donors are
                    notified.
                  </div>
                ) : null}

                {/* Actions */}
                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                  <BLButton
                    type="button"
                    variant="ghost"
                    onClick={() => tryLeave("/hospital")}
                    data-testid="new-request-cancel"
                  >
                    Cancel
                  </BLButton>
                  <BLButton
                    type="submit"
                    loading={loading}
                    fullWidth
                    className="sm:!w-auto"
                    data-testid="new-request-submit"
                  >
                    Find blood banks
                  </BLButton>
                </div>
                <p className="text-[13px] text-[var(--bl-text-secondary)] text-center sm:text-right -mt-2">
                  Next, you will see the closest banks and why they are ranked.
                </p>
              </form>
            </BLCard>
          </div>
        </PageContainer>
      </main>
      <Footer />

      {/* Change address modal */}
      <BLModal
        open={addressModalOpen}
        onClose={() => setAddressModalOpen(false)}
        title="Change delivery address"
        data-testid="address-modal"
        footer={
          <>
            <BLButton
              variant="ghost"
              onClick={() => setAddressModalOpen(false)}
              data-testid="address-modal-cancel"
            >
              Cancel
            </BLButton>
            <BLButton
              onClick={() => {
                setDeliveryAddress(addressDraft);
                setAddressModalOpen(false);
              }}
              data-testid="address-modal-save"
            >
              Save address
            </BLButton>
          </>
        }
      >
        <BLInput
          label="Delivery address"
          value={addressDraft}
          onChange={(e) => setAddressDraft(e.target.value)}
          data-testid="address-modal-input"
        />
      </BLModal>

      {/* Leave-without-saving modal */}
      <BLModal
        open={leaveModal.open}
        onClose={() => setLeaveModal({ open: false, to: null })}
        title="Leave without saving?"
        data-testid="leave-modal"
        footer={
          <>
            <BLButton
              variant="secondary"
              onClick={() => {
                const to = leaveModal.to;
                setLeaveModal({ open: false, to: null });
                if (to) navigate(to);
              }}
              data-testid="leave-modal-leave"
            >
              Leave
            </BLButton>
            <BLButton
              onClick={() => setLeaveModal({ open: false, to: null })}
              data-testid="leave-modal-stay"
            >
              Stay
            </BLButton>
          </>
        }
      >
        <p className="text-sm text-[var(--bl-text-primary)]">
          Your request details have not been saved yet.
        </p>
      </BLModal>
    </div>
  );
}
