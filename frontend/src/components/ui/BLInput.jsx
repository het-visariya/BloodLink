import React, { useId, useState } from "react";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * BloodLink Input. Label above the field. " (required)" text, not just *.
 * Error shows after touch or on submit (never on first keystroke).
 */
const BLInput = React.forwardRef(function BLInput(
  {
    id,
    label,
    required = false,
    helper,
    error,
    type = "text",
    className,
    containerClassName,
    forceShowError = false,
    "data-testid": testId,
    onBlur,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const fieldId = id || autoId;
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState(false);
  const isPassword = type === "password";
  const effectiveType = isPassword && showPassword ? "text" : type;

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
        <input
          ref={ref}
          id={fieldId}
          type={effectiveType}
          aria-invalid={showError || undefined}
          aria-describedby={
            showError
              ? `${fieldId}-error`
              : helper
                ? `${fieldId}-helper`
                : undefined
          }
          data-testid={testId}
          onBlur={(e) => {
            setTouched(true);
            if (onBlur) onBlur(e);
          }}
          className={cn(
            "h-11 w-full rounded-[10px] bg-[var(--bl-surface)] px-3 text-base text-[var(--bl-text-primary)]",
            "border bl-transition placeholder:text-[var(--bl-text-secondary)]",
            showError
              ? "border-[var(--bl-critical-fg)]"
              : "border-[var(--bl-border)]",
            "focus:outline-none focus:border-[var(--bl-primary)]",
            isPassword && "pr-16",
            className,
          )}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-1 top-1 h-9 px-3 text-sm text-[var(--bl-primary)] rounded-[8px] hover:bg-[var(--bl-rose-tint)] bl-transition inline-flex items-center gap-1"
            data-testid={testId ? `${testId}-toggle-visibility` : undefined}
          >
            {showPassword ? (
              <>
                <EyeOff className="h-4 w-4" strokeWidth={1.5} /> Hide
              </>
            ) : (
              <>
                <Eye className="h-4 w-4" strokeWidth={1.5} /> Show
              </>
            )}
          </button>
        )}
      </div>
      {showError ? (
        <p
          id={`${fieldId}-error`}
          role="alert"
          className="flex items-center gap-1.5 text-[13px] text-[var(--bl-critical-fg)]"
        >
          <AlertCircle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          {error}
        </p>
      ) : helper ? (
        <p
          id={`${fieldId}-helper`}
          className="text-[13px] text-[var(--bl-text-secondary)]"
        >
          {helper}
        </p>
      ) : null}
    </div>
  );
});

export default BLInput;
