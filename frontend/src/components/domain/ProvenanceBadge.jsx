/**
 * ProvenanceBadge — small neutral badge showing data provenance.
 * SimulatedInventoryBadge — lavender badge for simulated stock views.
 */

export function ProvenanceBadge({ provenance }) {
  if (!provenance) return null;
  const styles = {
    real_directory: { bg: "var(--bl-teal-tint, #e0f5ef)", color: "var(--bl-teal, #0d7c66)", label: "Real data" },
    derived: { bg: "var(--bl-blue-tint, #e0eef5)", color: "var(--bl-blue, #2563eb)", label: "Derived" },
    simulated: { bg: "var(--bl-lavender-tint, #ede9fe)", color: "var(--bl-text-secondary, #64748b)", label: "Simulated" },
    historical_aggregate: { bg: "var(--bl-amber-tint, #fef3cd)", color: "var(--bl-amber, #92741e)", label: "Historical" },
  };
  const s = styles[provenance] || styles.simulated;
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium leading-none whitespace-nowrap"
      style={{ backgroundColor: s.bg, color: s.color }}
      data-testid={`provenance-badge-${provenance}`}
    >
      {s.label}
    </span>
  );
}

export function SimulatedInventoryBadge() {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border"
      style={{
        backgroundColor: "var(--bl-lavender-tint, #ede9fe)",
        borderColor: "var(--bl-border, #e2e8f0)",
        color: "var(--bl-text-secondary, #64748b)",
      }}
      data-testid="simulated-inventory-badge"
    >
      Simulated inventory
    </span>
  );
}

/**
 * DirectoryContact — renders a phone number as plain text, NOT as a tel: link.
 * For demo mode: shows the number with a "Directory contact" note.
 */
export function DirectoryContact({ phone }) {
  if (!phone) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]" data-testid="directory-contact-phone">
      <span className="text-[var(--bl-text-primary)]" style={{ userSelect: "text" }}>{phone}</span>
      <span className="text-[10px] text-[var(--bl-text-secondary)] font-medium">Directory contact</span>
    </span>
  );
}
