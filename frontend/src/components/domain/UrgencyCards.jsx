import React from "react";
import { Check } from "lucide-react";
import { URGENCY } from "@/lib/constants";
import { cn } from "@/lib/utils";

const OPTIONS = [
  {
    value: URGENCY.CRITICAL,
    title: "Critical",
    description: "Life-threatening. Alerts the top 3 banks now.",
    accent: "var(--bl-critical-fg)",
  },
  {
    value: URGENCY.URGENT,
    title: "Urgent",
    description: "Needed within hours.",
    accent: "var(--bl-urgent-fg)",
  },
  {
    value: URGENCY.STANDARD,
    title: "Standard",
    description: "Planned, needed within days.",
    accent: "var(--bl-standard-fg)",
  },
];

/**
 * Urgency picker as three large radio cards. Selected card gets a 2px border
 * in its urgency color plus a check icon.
 */
export default function UrgencyCards({ value, onChange, "data-testid": testId }) {
  return (
    <div
      role="radiogroup"
      aria-label="How urgent is this?"
      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      data-testid={testId}
    >
      {OPTIONS.map((opt) => {
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className={cn(
              "text-left p-4 rounded-[12px] bg-[var(--bl-surface)] bl-transition",
              "hover:bg-[var(--bl-rose-tint)] focus:outline-none",
            )}
            style={{
              border: selected ? `2px solid ${opt.accent}` : "1px solid var(--bl-border)",
              boxShadow: "var(--bl-shadow)",
              // keep height stable when border thickens by 1px
              padding: selected ? "15px" : "16px",
            }}
            data-testid={testId ? `${testId}-opt-${opt.value}` : undefined}
          >
            <div className="flex items-start justify-between gap-2">
              <div
                className="text-base font-medium"
                style={{ color: opt.accent }}
              >
                {opt.title}
              </div>
              {selected ? (
                <Check
                  className="h-5 w-5"
                  strokeWidth={2}
                  style={{ color: opt.accent }}
                  aria-hidden="true"
                />
              ) : null}
            </div>
            <p className="mt-1 text-sm text-[var(--bl-text-secondary)]">
              {opt.description}
            </p>
          </button>
        );
      })}
    </div>
  );
}
