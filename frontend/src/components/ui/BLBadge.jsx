import React from "react";
import { cn } from "@/lib/utils";

/**
 * Badge. Always has text (color alone never carries meaning).
 */
const VARIANT_STYLES = {
  critical: { bg: "var(--bl-critical-bg)", fg: "var(--bl-critical-fg)" },
  urgent: { bg: "var(--bl-urgent-bg)", fg: "var(--bl-urgent-fg)" },
  standard: { bg: "var(--bl-standard-bg)", fg: "var(--bl-standard-fg)" },
  healthy: { bg: "var(--bl-healthy-bg)", fg: "var(--bl-healthy-fg)" },
  low: { bg: "var(--bl-urgent-bg)", fg: "var(--bl-urgent-fg)" },
  shortage: { bg: "var(--bl-critical-bg)", fg: "var(--bl-critical-fg)" },
  expiring: { bg: "var(--bl-urgent-bg)", fg: "var(--bl-urgent-fg)" },
  info: { bg: "var(--bl-info-bg)", fg: "var(--bl-text-primary)" },
  neutral: { bg: "var(--bl-neutral-bg)", fg: "var(--bl-neutral-fg)" },
};

export default function BLBadge({
  variant = "neutral",
  icon: Icon,
  children,
  className,
  "data-testid": testId,
}) {
  const { bg, fg } = VARIANT_STYLES[variant] || VARIANT_STYLES.neutral;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-medium whitespace-nowrap",
        className,
      )}
      style={{ backgroundColor: bg, color: fg }}
      data-testid={testId}
    >
      {Icon ? (
        <Icon className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
      ) : null}
      {children}
    </span>
  );
}
