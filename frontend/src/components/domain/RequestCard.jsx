import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import BLBadge from "@/components/ui/BLBadge";
import BLButton from "@/components/ui/BLButton";
import StatusTimeline from "@/components/domain/StatusTimeline";
import CountdownTimer from "@/components/domain/CountdownTimer";
import { COMPONENTS, REQUEST_STATUS, STATUS_LABELS, URGENCY } from "@/lib/constants";
import { formatRelative, formatUnits } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const URGENCY_VARIANT = {
  [URGENCY.CRITICAL]: "critical",
  [URGENCY.URGENT]: "urgent",
  [URGENCY.STANDARD]: "standard",
};

const STATUS_VARIANT = {
  [REQUEST_STATUS.REQUESTED]: "info",
  [REQUEST_STATUS.MATCHED_NOTIFIED]: "info",
  [REQUEST_STATUS.ACCEPTED_RESERVED]: "healthy",
  [REQUEST_STATUS.DISPATCHED]: "healthy",
  [REQUEST_STATUS.FULFILLED]: "healthy",
  [REQUEST_STATUS.CANCELLED]: "neutral",
};

/**
 * Request card used on the hospital dashboard. Critical requests get a 4px
 * left border and (while waiting) a countdown timer.
 */
export default function RequestCard({ request, "data-testid": testId }) {
  const critical = request.urgency === URGENCY.CRITICAL;
  const waitingForBank =
    request.status === REQUEST_STATUS.REQUESTED ||
    request.status === REQUEST_STATUS.MATCHED_NOTIFIED;

  return (
    <article
      className={cn(
        "bg-[var(--bl-surface)] border border-[var(--bl-border)] p-4 sm:p-5 bl-transition",
        critical ? "bl-critical-card" : "rounded-[12px]",
      )}
      style={{ boxShadow: "var(--bl-shadow)" }}
      data-testid={testId || `request-card-${request.id}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-6">
        {/* Group + component block */}
        <div className="lg:w-[150px] shrink-0">
          <div className="flex items-baseline gap-2">
            <span className="text-[28px] leading-8 font-medium text-[var(--bl-text-primary)]">
              {request.bloodGroup}
            </span>
            {critical ? (
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bl-critical-pulse"
                style={{ backgroundColor: "var(--bl-critical-fg)" }}
                aria-hidden="true"
              />
            ) : null}
          </div>
          <div className="text-[13px] text-[var(--bl-text-secondary)] mt-1">
            {COMPONENTS[request.component] || request.component}
          </div>
          <div className="text-sm text-[var(--bl-text-primary)] mt-1">
            {formatUnits(request.units)}
          </div>
        </div>

        {/* Badges + timeline */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <BLBadge variant={URGENCY_VARIANT[request.urgency] || "neutral"}>
              {request.urgency}
            </BLBadge>
            <BLBadge variant={STATUS_VARIANT[request.status] || "neutral"}>
              {STATUS_LABELS[request.status] || request.status}
            </BLBadge>
            {critical && waitingForBank && request.acceptDeadline ? (
              <span className="inline-flex items-center gap-1 text-[13px] text-[var(--bl-text-secondary)]">
                Waiting for a bank:{" "}
                <CountdownTimer deadline={request.acceptDeadline} />
              </span>
            ) : null}
          </div>
          <div className="mt-3">
            <StatusTimeline
              statusHistory={request.statusHistory}
              currentStatus={request.status}
              compact
            />
          </div>
          <div className="mt-2 text-[13px] text-[var(--bl-text-secondary)]">
            Created {formatRelative(request.createdAt)}
          </div>
        </div>

        {/* Action */}
        <div className="lg:w-[170px] shrink-0 lg:text-right">
          <Link to={`/hospital/request/${request.id}`}>
            <BLButton
              variant="ghost"
              data-testid={`request-card-view-${request.id}`}
            >
              View live status
              <ArrowRight className="h-4 w-4 ml-1" strokeWidth={1.5} />
            </BLButton>
          </Link>
        </div>
      </div>
    </article>
  );
}
