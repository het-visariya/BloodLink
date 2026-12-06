import React, { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Stepper (units). Minus / number / plus; number is editable, clamped on blur.
 * Minus disabled at min; plus disabled at max.
 */
export default function BLStepper({
  value,
  onChange,
  min = 1,
  max = 50,
  ariaLabel = "Units",
  "data-testid": testId,
}) {
  const [text, setText] = useState(String(value));

  React.useEffect(() => {
    setText(String(value));
  }, [value]);

  function commit(raw) {
    const n = Math.round(Number(raw));
    if (Number.isNaN(n)) {
      onChange(min);
      setText(String(min));
      return;
    }
    const clamped = Math.min(max, Math.max(min, n));
    onChange(clamped);
    setText(String(clamped));
  }

  return (
    <div
      className="inline-flex items-center gap-2"
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
    >
      <button
        type="button"
        aria-label="Decrease"
        disabled={value <= min}
        onClick={() => commit(value - 1)}
        className={cn(
          "h-11 w-11 rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-surface)] inline-flex items-center justify-center bl-transition",
          value <= min
            ? "opacity-50 cursor-not-allowed"
            : "hover:bg-[var(--bl-rose-tint)]",
        )}
        data-testid={testId ? `${testId}-decrease` : undefined}
      >
        <Minus className="h-5 w-5" strokeWidth={1.5} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ""))}
        onBlur={(e) => commit(e.target.value)}
        aria-label={ariaLabel}
        className="h-11 w-14 rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-surface)] text-center text-base font-medium text-[var(--bl-text-primary)] focus:outline-none focus:border-[var(--bl-primary)] bl-transition"
        data-testid={testId ? `${testId}-value` : undefined}
      />
      <button
        type="button"
        aria-label="Increase"
        disabled={value >= max}
        onClick={() => commit(value + 1)}
        className={cn(
          "h-11 w-11 rounded-[10px] border border-[var(--bl-border)] bg-[var(--bl-surface)] inline-flex items-center justify-center bl-transition",
          value >= max
            ? "opacity-50 cursor-not-allowed"
            : "hover:bg-[var(--bl-rose-tint)]",
        )}
        data-testid={testId ? `${testId}-increase` : undefined}
      >
        <Plus className="h-5 w-5" strokeWidth={1.5} />
      </button>
    </div>
  );
}
