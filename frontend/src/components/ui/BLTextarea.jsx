import React, { useId, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * BloodLink Textarea. Matches BLInput visual language, with a live character
 * counter when maxLength is set.
 */
const BLTextarea = React.forwardRef(function BLTextarea(
  {
    id,
    label,
    required = false,
    helper,
    error,
    maxLength,
    rows = 4,
    className,
    containerClassName,
    value = "",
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
  const counter = typeof maxLength === "number"
    ? `${(value || "").length}/${maxLength}`
    : null;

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
      <textarea
        ref={ref}
        id={fieldId}
        rows={rows}
        maxLength={maxLength}
        value={value}
        onChange={onChange}
        onBlur={(e) => {
          setTouched(true);
          if (onBlur) onBlur(e);
        }}
        aria-invalid={showError || undefined}
        data-testid={testId}
        className={cn(
          "w-full rounded-[10px] bg-[var(--bl-surface)] p-3 text-base text-[var(--bl-text-primary)]",
          "border bl-transition placeholder:text-[var(--bl-text-secondary)] resize-y",
          showError
            ? "border-[var(--bl-critical-fg)]"
            : "border-[var(--bl-border)]",
          "focus:outline-none focus:border-[var(--bl-primary)]",
          className,
        )}
        {...rest}
      />
      <div className="flex items-start justify-between gap-2">
        {showError ? (
          <p role="alert" className="text-[13px] text-[var(--bl-critical-fg)]">
            {error}
          </p>
        ) : helper ? (
          <p className="text-[13px] text-[var(--bl-text-secondary)]">{helper}</p>
        ) : (
          <span />
        )}
        {counter ? (
          <p className="text-[13px] text-[var(--bl-text-secondary)] shrink-0">
            {counter}
          </p>
        ) : null}
      </div>
    </div>
  );
});

export default BLTextarea;
