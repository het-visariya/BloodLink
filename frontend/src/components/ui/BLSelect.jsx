import React, { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * BloodLink native <select> wrapper. Matches BLInput visual language.
 * Errors show after the field is touched (blur) or when forceShowError is true
 * (e.g. on submit) — never on first render.
 */
const BLSelect = React.forwardRef(function BLSelect(
  {
    id,
    label,
    required = false,
    helper,
    error,
    options = [],
    placeholder = "Choose an option",
    className,
    containerClassName,
    value,
    onChange,
    onBlur,
    forceShowError = false,
    "data-testid": testId,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const fieldId = id || autoId;
  const [touched, setTouched] = useState(false);
  const showError = Boolean(error) && (touched || forceShowError);
  return (
    <div className={cn("flex flex-col gap-1.5", containerClassName)}>
      {label && (
        <label
          htmlFor={fieldId}
          className="text-[14px] font-medium text-[var(--bl-text-primary)]"
        >
          {label}
          {required && (
            <span className="text-[var(--bl-text-secondary)] font-normal"> (required)</span>
          )}
        </label>
      )}
      <div className="relative">
        <select
          ref={ref}
          id={fieldId}
          value={value ?? ""}
          onChange={onChange}
          onBlur={(e) => {
            setTouched(true);
            if (onBlur) onBlur(e);
          }}
          data-testid={testId}
          aria-invalid={showError || undefined}
          className={cn(
            "h-11 w-full appearance-none rounded-[10px] bg-[var(--bl-surface)] px-3 pr-10 text-base text-[var(--bl-text-primary)]",
            "border bl-transition",
            showError
              ? "border-[var(--bl-critical-fg)]"
              : "border-[var(--bl-border)]",
            "focus:outline-none focus:border-[var(--bl-primary)]",
            className,
          )}
          {...rest}
        >
          <option value="" disabled>
            {placeholder}
          </option>
          {options.map((opt) => {
            const o = typeof opt === "string" ? { label: opt, value: opt } : opt;
            return (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            );
          })}
        </select>
        <ChevronDown
          className="absolute right-3 top-1/2 -translate-y-1/2 h-5 w-5 text-[var(--bl-text-secondary)] pointer-events-none"
          aria-hidden="true"
          strokeWidth={1.5}
        />
      </div>
      {showError ? (
        <p role="alert" className="text-[13px] text-[var(--bl-critical-fg)]">
          {error}
        </p>
      ) : helper ? (
        <p className="text-[13px] text-[var(--bl-text-secondary)]">{helper}</p>
      ) : null}
    </div>
  );
});

export default BLSelect;
