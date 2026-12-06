import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * BloodLink Button. Variants: primary, secondary, ghost, danger.
 * Sizes: md (44px — default, min touch target) and sm (36px — tables only).
 * Loading replaces the icon with a spinner and blocks clicks to prevent double-submit.
 */
const VARIANT_CLASSES = {
  primary:
    "bg-[var(--bl-primary)] text-[var(--bl-on-primary)] hover:bg-[var(--bl-primary-hover)] active:bg-[var(--bl-primary-pressed)] border border-transparent",
  secondary:
    "bg-[var(--bl-surface)] text-[var(--bl-primary)] border border-[var(--bl-primary)] hover:bg-[var(--bl-rose-tint)]",
  ghost:
    "bg-transparent text-[var(--bl-primary)] border border-transparent hover:bg-[var(--bl-rose-tint)]",
  danger:
    "bg-[var(--bl-critical-fg)] text-white hover:brightness-95 border border-transparent",
};

const SIZE_CLASSES = {
  md: "h-11 px-5 text-base",
  sm: "h-9 px-4 text-sm",
};

const BLButton = React.forwardRef(function BLButton(
  {
    variant = "primary",
    size = "md",
    leftIcon: LeftIcon,
    loading = false,
    disabled = false,
    fullWidth = false,
    type = "button",
    className,
    children,
    onClick,
    "data-testid": testId,
    ...rest
  },
  ref,
) {
  const isDisabled = disabled || loading;
  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      onClick={isDisabled ? undefined : onClick}
      data-testid={testId}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[10px] font-medium bl-transition select-none",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth && "w-full",
        isDisabled && "opacity-50 cursor-not-allowed hover:bg-transparent",
        isDisabled && variant === "primary" && "hover:bg-[var(--bl-primary)]",
        isDisabled && variant === "secondary" && "hover:bg-[var(--bl-surface)]",
        isDisabled && variant === "danger" && "hover:brightness-100",
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      ) : LeftIcon ? (
        <LeftIcon className="h-5 w-5" aria-hidden="true" strokeWidth={1.5} />
      ) : null}
      <span>{children}</span>
    </button>
  );
});

export default BLButton;
