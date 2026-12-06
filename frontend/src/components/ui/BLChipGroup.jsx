import React, { useRef } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Single-select chip group rendered as a radiogroup.
 * Arrow keys move selection; Space/Enter selects.
 * Each chip min 44x56.
 */
export default function BLChipGroup({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  chipsPerRowMobile,
  chipsPerRowDesktop,
  "data-testid": testId,
}) {
  const containerRef = useRef(null);
  const items = options.map((o) =>
    typeof o === "string" ? { label: o, value: o } : o,
  );

  function moveFocus(delta) {
    const idx = items.findIndex((o) => o.value === value);
    const next = (idx + delta + items.length) % items.length;
    onChange(items[next].value);
    const btn = containerRef.current?.querySelectorAll('[role="radio"]')[next];
    btn?.focus();
  }

  function onKeyDown(e, opt) {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      moveFocus(1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      moveFocus(-1);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      onChange(opt.value);
    }
  }

  const gridStyle =
    chipsPerRowMobile && chipsPerRowDesktop
      ? {
          display: "grid",
          gap: "8px",
          gridTemplateColumns: `repeat(${chipsPerRowMobile}, minmax(0, 1fr))`,
        }
      : null;

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn("flex flex-wrap gap-2", className)}
      style={gridStyle || undefined}
    >
      {items.map((opt) => {
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!value && items[0].value === opt.value) ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, opt)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[56px] px-4 rounded-[10px] text-sm font-medium bl-transition border",
              selected
                ? "bg-[var(--bl-primary)] text-white border-[var(--bl-primary)]"
                : "bg-[var(--bl-surface)] text-[var(--bl-text-primary)] border-[var(--bl-border)] hover:bg-[var(--bl-rose-tint)]",
            )}
            data-testid={testId ? `${testId}-opt-${opt.value}` : undefined}
          >
            {selected && (
              <Check className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
