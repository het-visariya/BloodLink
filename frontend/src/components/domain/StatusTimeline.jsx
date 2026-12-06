import React from "react";
import { Check } from "lucide-react";
import {
  REQUEST_STATUS,
  STATUS_LABELS,
  TIMELINE_ORDER,
} from "@/lib/constants";
import { formatDateTime } from "@/lib/formatters";
import BLBadge from "@/components/ui/BLBadge";
import { cn } from "@/lib/utils";

/**
 * StatusTimeline. 5 steps.
 * Vertical on mobile; horizontal on lg screens if room.
 * Completed = teal filled circle with white check; current = primary filled with white dot;
 * upcoming = white with gray border.
 */
export default function StatusTimeline({
  statusHistory = [],
  currentStatus,
  compact = false,
  "data-testid": testId,
}) {
  const cancelled = currentStatus === REQUEST_STATUS.CANCELLED;
  const currentIdx = TIMELINE_ORDER.indexOf(currentStatus);

  const firstByStatus = new Map();
  for (const entry of statusHistory) {
    if (!firstByStatus.has(entry.status)) firstByStatus.set(entry.status, entry);
  }

  if (cancelled) {
    return (
      <div
        className="flex items-center gap-3 opacity-60"
        data-testid={testId}
      >
        <BLBadge variant="neutral">Cancelled</BLBadge>
        <span className="text-[13px] text-[var(--bl-text-secondary)]">
          This request was cancelled.
        </span>
      </div>
    );
  }

  if (compact) {
    return (
      <div className="flex items-center gap-2" data-testid={testId}>
        <span
          className="h-3 w-3 rounded-full"
          style={{ backgroundColor: "var(--bl-primary)" }}
          aria-hidden="true"
        />
        <span className="text-sm text-[var(--bl-text-primary)]">
          {STATUS_LABELS[currentStatus] || "In progress"}
        </span>
      </div>
    );
  }

  return (
    <ol
      className="flex flex-col lg:flex-row lg:items-start gap-4 lg:gap-0"
      data-testid={testId}
    >
      {TIMELINE_ORDER.map((status, i) => {
        const isCurrent = i === currentIdx;
        const isDone = i < currentIdx;
        const entry = firstByStatus.get(status);
        const circleBg = isDone
          ? "var(--bl-teal)"
          : isCurrent
            ? "var(--bl-primary)"
            : "var(--bl-surface)";
        const circleBorder = isDone || isCurrent ? "transparent" : "var(--bl-border)";
        const segmentDone = i < currentIdx;

        return (
          <li
            key={status}
            className={cn(
              "flex lg:flex-col lg:items-center flex-1 min-w-0 gap-3 lg:gap-2",
            )}
          >
            <div className="flex lg:w-full items-center lg:flex-col">
              <div className="flex items-center justify-center shrink-0">
                <span
                  className="h-7 w-7 rounded-full inline-flex items-center justify-center"
                  style={{
                    backgroundColor: circleBg,
                    border: `1px solid ${circleBorder}`,
                  }}
                  aria-hidden="true"
                >
                  {isDone ? (
                    <Check className="h-4 w-4 text-white" strokeWidth={2} />
                  ) : isCurrent ? (
                    <span
                      className="h-2 w-2 rounded-full bg-white"
                      aria-hidden="true"
                    />
                  ) : null}
                </span>
              </div>

              {/* connector line (only between steps) */}
              {i < TIMELINE_ORDER.length - 1 && (
                <>
                  {/* mobile vertical fill through flex column neighbor: here we use horizontal line in row; vertical hidden on mobile for simplicity */}
                  <span
                    className="hidden lg:block flex-1 h-px mx-2"
                    style={{
                      backgroundColor: segmentDone
                        ? "var(--bl-teal)"
                        : "var(--bl-border)",
                    }}
                    aria-hidden="true"
                  />
                </>
              )}
            </div>

            <div className="lg:text-center min-w-0">
              <div className="text-sm font-medium text-[var(--bl-text-primary)]">
                {STATUS_LABELS[status]}
              </div>
              {(isDone || isCurrent) && entry?.at ? (
                <div className="text-[13px] text-[var(--bl-text-secondary)]">
                  {formatDateTime(entry.at)}
                </div>
              ) : null}
              {(isDone || isCurrent) && entry?.by ? (
                <div className="text-[13px] text-[var(--bl-text-secondary)]">
                  by {entry.by}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
