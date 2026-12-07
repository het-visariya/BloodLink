import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageContainer from "@/components/layout/PageContainer";
import BLCard from "@/components/ui/BLCard";
import BLButton from "@/components/ui/BLButton";
import BLBadge from "@/components/ui/BLBadge";
import BLInput from "@/components/ui/BLInput";
import BLSelect from "@/components/ui/BLSelect";
import BLSkeleton from "@/components/ui/BLSkeleton";
import BLModal from "@/components/ui/BLModal";
import BLChipGroup from "@/components/ui/BLChipGroup";
import BLStepper from "@/components/ui/BLStepper";
import BloodGroupChips from "@/components/domain/BloodGroupChips";
import EmptyState from "@/components/ui/EmptyState";
import { SimulatedInventoryBadge } from "@/components/domain/ProvenanceBadge";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/BLToast";
import {
  listBags,
  addBags,
  updateBagStatus,
} from "@/services/api";
import {
  BAG_STATUS,
  BLOOD_GROUPS,
  COMPONENTS,
  isExpiringSoon,
} from "@/lib/constants";
import { formatDate } from "@/lib/formatters";

const COMPONENT_OPTIONS = Object.entries(COMPONENTS).map(([value, label]) => ({
  value,
  label,
}));

const PAGE_SIZE = 15;

const EXPIRY_DAYS_BY_COMPONENT = {
  RED_CELLS: 35,
  WHOLE_BLOOD: 35,
  PLATELETS: 5,
  PLASMA: 365,
};

function toInputDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function nextStatuses(cur) {
  if (cur === BAG_STATUS.AVAILABLE) return [{ v: BAG_STATUS.RESERVED, l: "Mark as Reserved" }];
  if (cur === BAG_STATUS.RESERVED)
    return [
      { v: BAG_STATUS.AVAILABLE, l: "Return to Available" },
      { v: BAG_STATUS.DISPATCHED, l: "Mark as Dispatched" },
    ];
  return [];
}

export default function BankInventory() {
  const { user } = useAuth();
  const toast = useToast();
  const [sp] = useSearchParams();
  const [bags, setBags] = useState([]);
  const [status, setStatus] = useState("loading");
  const [search, setSearch] = useState("");
  const [fGroup, setFGroup] = useState("");
  const [fComp, setFComp] = useState("");
  const [fStatus, setFStatus] = useState(sp.get("status") || "");
  const [onlyExpiring, setOnlyExpiring] = useState(sp.get("expiring") === "1");
  const [page, setPage] = useState(1);
  const [addOpen, setAddOpen] = useState(sp.get("add") === "1");

  const load = useCallback(async () => {
    if (!user?.bankId) return;
    setStatus("loading");
    try {
      const list = await listBags(user.bankId);
      setBags(list);
      setStatus("ok");
    } catch {
      setStatus("error");
    }
  }, [user?.bankId]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bags
      .filter((b) => {
        if (fGroup && b.bloodGroup !== fGroup) return false;
        if (fComp && b.component !== fComp) return false;
        if (fStatus && b.status !== fStatus) return false;
        if (onlyExpiring && !(b.status === BAG_STATUS.AVAILABLE && isExpiringSoon(b.expiresOn)))
          return false;
        if (!q) return true;
        return b.id.toLowerCase().includes(q);
      })
      .sort((a, b) => new Date(a.expiresOn) - new Date(b.expiresOn));
  }, [bags, search, fGroup, fComp, fStatus, onlyExpiring]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  useEffect(() => setPage(1), [search, fGroup, fComp, fStatus, onlyExpiring]);

  const filtersActive = Boolean(search || fGroup || fComp || fStatus || onlyExpiring);
  function clearFilters() {
    setSearch("");
    setFGroup("");
    setFComp("");
    setFStatus("");
    setOnlyExpiring(false);
  }

  async function changeStatus(bag, next) {
    try {
      await updateBagStatus(bag.id, next);
      toast.success("Bag updated.");
      load();
    } catch (e) {
      toast.error(e.message);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar variant="role" />
      <main className="flex-1 py-8 lg:py-12">
        <PageContainer>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h1 className="text-[24px] leading-8 sm:text-[28px] sm:leading-9 font-medium flex items-center gap-2">
              Inventory <SimulatedInventoryBadge />
            </h1>
            <BLButton leftIcon={Plus} onClick={() => setAddOpen(true)} data-testid="inventory-add-btn">
              Add blood units
            </BLButton>
          </div>

          <div className="mt-6 grid grid-cols-1 lg:grid-cols-4 gap-3">
            <BLInput
              label="Search by bag ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              data-testid="inventory-search"
            />
            <BLSelect
              label="Blood group"
              value={fGroup}
              onChange={(e) => setFGroup(e.target.value)}
              placeholder="Any group"
              options={BLOOD_GROUPS}
              data-testid="inventory-group"
            />
            <BLSelect
              label="Component"
              value={fComp}
              onChange={(e) => setFComp(e.target.value)}
              placeholder="Any component"
              options={COMPONENT_OPTIONS}
              data-testid="inventory-component"
            />
            <BLSelect
              label="Status"
              value={fStatus}
              onChange={(e) => setFStatus(e.target.value)}
              placeholder="Any status"
              options={[
                { value: BAG_STATUS.AVAILABLE, label: "Available" },
                { value: BAG_STATUS.RESERVED, label: "Reserved" },
                { value: BAG_STATUS.DISPATCHED, label: "Dispatched" },
              ]}
              data-testid="inventory-status"
            />
          </div>

          <div className="mt-3 flex items-center gap-3 flex-wrap">
            <label className="inline-flex items-center gap-2 text-sm text-[var(--bl-text-primary)]">
              <input
                type="checkbox"
                checked={onlyExpiring}
                onChange={(e) => setOnlyExpiring(e.target.checked)}
                data-testid="inventory-expiring-only"
              />
              Expiring within 5 days
            </label>
            {filtersActive ? (
              <BLButton variant="ghost" onClick={clearFilters} data-testid="inventory-clear">
                Clear filters
              </BLButton>
            ) : null}
          </div>

          <div className="mt-6">
            {status === "loading" ? (
              <BLSkeleton className="h-40 w-full rounded-[12px]" />
            ) : status === "error" ? (
              <BLCard>
                <p className="text-sm text-[var(--bl-critical-fg)]">
                  We could not load inventory.
                </p>
              </BLCard>
            ) : filtered.length === 0 ? (
              <BLCard>
                <EmptyState
                  message={
                    filtersActive ? "No bags match your filters." : "No bags yet."
                  }
                  actionLabel={filtersActive ? "Clear filters" : "Add blood units"}
                  onAction={filtersActive ? clearFilters : () => setAddOpen(true)}
                />
              </BLCard>
            ) : (
              <>
                {/* Desktop table */}
                <div
                  className="hidden lg:block bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] overflow-hidden"
                  style={{ boxShadow: "var(--bl-shadow)" }}
                  data-testid="inventory-table"
                >
                  <table className="w-full text-sm">
                    <thead
                      className="text-[13px] text-[var(--bl-text-secondary)] text-left"
                      style={{ backgroundColor: "var(--bl-page)" }}
                    >
                      <tr>
                        <th className="px-4 py-3 font-medium">Bag ID</th>
                        <th className="px-4 py-3 font-medium">Blood group</th>
                        <th className="px-4 py-3 font-medium">Component</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Collected on</th>
                        <th className="px-4 py-3 font-medium">Expires on</th>
                        <th className="px-4 py-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((b) => (
                        <Row key={b.id} bag={b} onChangeStatus={changeStatus} />
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Mobile cards */}
                <div className="lg:hidden flex flex-col gap-3">
                  {pageRows.map((b) => (
                    <MobileBag key={b.id} bag={b} onChangeStatus={changeStatus} />
                  ))}
                </div>
                {/* Pagination */}
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <p className="text-[13px] text-[var(--bl-text-secondary)]">
                    Showing {(page - 1) * PAGE_SIZE + 1} to{" "}
                    {Math.min(filtered.length, page * PAGE_SIZE)} of {filtered.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <BLButton
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                      data-testid="inventory-prev"
                    >
                      Previous
                    </BLButton>
                    <BLButton
                      variant="secondary"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      data-testid="inventory-next"
                    >
                      Next
                    </BLButton>
                  </div>
                </div>
              </>
            )}
          </div>
        </PageContainer>
      </main>
      <Footer />
      <AddBagsModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          setAddOpen(false);
          load();
        }}
        bankId={user?.bankId}
      />
    </div>
  );
}

function statusBadge(bag) {
  if (bag.status === BAG_STATUS.AVAILABLE) {
    const expiring = isExpiringSoon(bag.expiresOn);
    return (
      <span className="inline-flex items-center gap-1">
        <BLBadge variant="healthy">Available</BLBadge>
        {expiring ? <BLBadge variant="expiring">Expiring soon</BLBadge> : null}
      </span>
    );
  }
  if (bag.status === BAG_STATUS.RESERVED) return <BLBadge variant="info">Reserved</BLBadge>;
  if (bag.status === BAG_STATUS.DISPATCHED) return <BLBadge variant="neutral">Dispatched</BLBadge>;
  return <BLBadge variant="neutral">{bag.status}</BLBadge>;
}

function expiryText(expiresOn) {
  const diff = Math.ceil(
    (new Date(expiresOn).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
  );
  const color =
    diff <= 0
      ? "var(--bl-critical-fg)"
      : diff <= 5
        ? "var(--bl-urgent-fg)"
        : "var(--bl-text-primary)";
  const text =
    diff <= 0
      ? "Expired"
      : diff === 1
        ? "Expires in 1 day"
        : `Expires in ${diff} days`;
  return <span style={{ color }}>{text}</span>;
}

function Row({ bag, onChangeStatus }) {
  const options = nextStatuses(bag.status);
  return (
    <tr className="border-t border-[var(--bl-border)]">
      <td className="px-4 py-3 font-medium">{bag.id.slice(-6).toUpperCase()}</td>
      <td className="px-4 py-3">{bag.bloodGroup}</td>
      <td className="px-4 py-3">{COMPONENTS[bag.component] || bag.component}</td>
      <td className="px-4 py-3">{statusBadge(bag)}</td>
      <td className="px-4 py-3 text-[var(--bl-text-secondary)]">
        {formatDate(bag.collectedOn)}
      </td>
      <td className="px-4 py-3">{expiryText(bag.expiresOn)}</td>
      <td className="px-4 py-3 text-right">
        {options.length === 0 ? (
          <span className="text-[13px] text-[var(--bl-text-secondary)]">—</span>
        ) : (
          <select
            className="h-9 rounded-[8px] border border-[var(--bl-border)] bg-[var(--bl-surface)] px-2 text-sm bl-transition focus:outline-none focus:border-[var(--bl-primary)]"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) onChangeStatus(bag, e.target.value);
              e.target.value = "";
            }}
            data-testid={`inventory-action-${bag.id}`}
            aria-label="Update status"
          >
            <option value="" disabled>
              Update status
            </option>
            {options.map((o) => (
              <option key={o.v} value={o.v}>
                {o.l}
              </option>
            ))}
          </select>
        )}
      </td>
    </tr>
  );
}

function MobileBag({ bag, onChangeStatus }) {
  const options = nextStatuses(bag.status);
  return (
    <BLCard>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-base font-medium">
            Bag {bag.id.slice(-6).toUpperCase()}
          </div>
          <div className="text-[13px] text-[var(--bl-text-secondary)]">
            {bag.bloodGroup} · {COMPONENTS[bag.component] || bag.component}
          </div>
          <div className="mt-1 text-[13px]">{expiryText(bag.expiresOn)}</div>
        </div>
        <div>{statusBadge(bag)}</div>
      </div>
      {options.length > 0 ? (
        <select
          className="mt-3 h-10 w-full rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-surface)] px-2 text-sm"
          defaultValue=""
          onChange={(e) => {
            if (e.target.value) onChangeStatus(bag, e.target.value);
            e.target.value = "";
          }}
          aria-label="Update status"
        >
          <option value="" disabled>
            Update status
          </option>
          {options.map((o) => (
            <option key={o.v} value={o.v}>
              {o.l}
            </option>
          ))}
        </select>
      ) : null}
    </BLCard>
  );
}

function AddBagsModal({ open, onClose, onAdded, bankId }) {
  const toast = useToast();
  const [group, setGroup] = useState("");
  const [component, setComponent] = useState("");
  const [qty, setQty] = useState(1);
  const [collected, setCollected] = useState(toInputDate(new Date()));
  const [expires, setExpires] = useState(
    toInputDate(new Date(Date.now() + 35 * 24 * 60 * 60 * 1000)),
  );
  const [showErrors, setShowErrors] = useState(false);
  const [loading, setLoading] = useState(false);

  // Auto-recompute expiry when component or collection changes.
  useEffect(() => {
    if (!component) return;
    const days = EXPIRY_DAYS_BY_COMPONENT[component] || 35;
    const base = new Date(collected);
    const exp = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
    setExpires(toInputDate(exp));
  }, [component, collected]);

  useEffect(() => {
    if (open) {
      setGroup("");
      setComponent("");
      setQty(1);
      setCollected(toInputDate(new Date()));
      setShowErrors(false);
    }
  }, [open]);

  const errors = {};
  if (!group) errors.group = "Choose a blood group.";
  if (!component) errors.component = "Choose a component.";
  if (!collected) errors.collected = "Choose a collection date.";
  else if (new Date(collected).setHours(23, 59, 59, 999) < Date.now() - 24 * 60 * 60 * 1000)
    errors.collected = "Collection date is too old.";
  else if (new Date(collected).getTime() > Date.now() + 60 * 1000)
    errors.collected = "Collection date cannot be in the future.";
  if (!expires) errors.expires = "Choose an expiry date.";
  else if (new Date(expires).getTime() <= new Date(collected).getTime())
    errors.expires = "Expiry must be after the collection date.";

  async function onSave() {
    setShowErrors(true);
    if (Object.keys(errors).length > 0) return;
    setLoading(true);
    try {
      const entries = Array.from({ length: qty }).map(() => ({
        bloodGroup: group,
        component,
        collectedOn: new Date(collected).toISOString(),
        expiresOn: new Date(expires).toISOString(),
      }));
      await addBags(bankId, entries);
      toast.success(`${qty} units added`);
      onAdded();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <BLModal
      open={open}
      onClose={onClose}
      title="Add blood units"
      data-testid="add-bags-modal"
      footer={
        <>
          <BLButton variant="ghost" onClick={onClose}>
            Cancel
          </BLButton>
          <BLButton loading={loading} onClick={onSave} data-testid="add-bags-save">
            Save units
          </BLButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-[14px] font-medium mb-2">
            Blood group{" "}
            <span className="text-[var(--bl-text-secondary)] font-normal">(required)</span>
          </p>
          <BloodGroupChips value={group} onChange={setGroup} data-testid="add-bags-group" />
          {showErrors && errors.group ? (
            <p className="mt-1 text-[13px] text-[var(--bl-critical-fg)]">
              {errors.group}
            </p>
          ) : null}
        </div>
        <div>
          <p className="text-[14px] font-medium mb-2">
            Component{" "}
            <span className="text-[var(--bl-text-secondary)] font-normal">(required)</span>
          </p>
          <BLChipGroup
            ariaLabel="Component"
            options={COMPONENT_OPTIONS}
            value={component}
            onChange={setComponent}
            data-testid="add-bags-component"
          />
          {showErrors && errors.component ? (
            <p className="mt-1 text-[13px] text-[var(--bl-critical-fg)]">
              {errors.component}
            </p>
          ) : null}
        </div>
        <div>
          <p className="text-[14px] font-medium mb-2">Quantity</p>
          <BLStepper value={qty} onChange={setQty} min={1} max={50} />
        </div>
        <BLInput
          label="Collection date"
          type="date"
          value={collected}
          onChange={(e) => setCollected(e.target.value)}
          error={errors.collected}
          forceShowError={showErrors}
          data-testid="add-bags-collected"
        />
        <BLInput
          label="Expiry date"
          type="date"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
          error={errors.expires}
          forceShowError={showErrors}
          data-testid="add-bags-expires"
        />
      </div>
    </BLModal>
  );
}
