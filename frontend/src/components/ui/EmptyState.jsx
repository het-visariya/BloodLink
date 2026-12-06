import React from "react";
import BLButton from "@/components/ui/BLButton";

/**
 * EmptyState. Centered, outline icon, one sentence, optional primary button.
 */
export default function EmptyState({
  icon: Icon,
  message,
  actionLabel,
  onAction,
  "data-testid": testId,
}) {
  return (
    <div
      className="flex flex-col items-center text-center py-12 px-6"
      data-testid={testId}
    >
      {Icon ? (
        <Icon
          className="h-12 w-12 mb-3"
          color="#B4A4AB"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      ) : null}
      <p className="text-base text-[var(--bl-text-primary)]">{message}</p>
      {actionLabel && onAction ? (
        <div className="mt-4">
          <BLButton onClick={onAction} data-testid={testId ? `${testId}-action` : undefined}>
            {actionLabel}
          </BLButton>
        </div>
      ) : null}
    </div>
  );
}
