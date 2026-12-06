import React from "react";
import { AlertCircle } from "lucide-react";
import BLButton from "@/components/ui/BLButton";

/**
 * ErrorState. Alert icon, plain sentence, "Try again" secondary button.
 */
export default function ErrorState({
  message = "Something did not work. Please try again.",
  onRetry,
  "data-testid": testId,
}) {
  return (
    <div
      className="flex flex-col items-center text-center py-12 px-6"
      data-testid={testId}
    >
      <AlertCircle
        className="h-12 w-12 mb-3"
        color="#B3263E"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <p className="text-base text-[var(--bl-text-primary)]">{message}</p>
      {onRetry ? (
        <div className="mt-4">
          <BLButton
            variant="secondary"
            onClick={onRetry}
            data-testid={testId ? `${testId}-retry` : "error-state-retry"}
          >
            Try again
          </BLButton>
        </div>
      ) : null}
    </div>
  );
}
