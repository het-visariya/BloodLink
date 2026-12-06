import React, { useEffect, useRef, useState } from "react";
import { formatCountdown } from "@/lib/formatters";

/**
 * CountdownTimer.
 * Takes a DEADLINE timestamp (ISO or ms). Recomputes from the real clock every tick
 * so a page refresh does not reset it. Under 60s the text turns rose.
 * Shows "Time is up" at 0 and calls onExpire exactly once.
 */
export default function CountdownTimer({
  deadline,
  onExpire,
  label,
  className,
  "data-testid": testId,
}) {
  const target = new Date(deadline).getTime();
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, Math.floor((target - Date.now()) / 1000)),
  );
  const firedRef = useRef(false);

  useEffect(() => {
    const t = setInterval(() => {
      const r = Math.max(0, Math.floor((target - Date.now()) / 1000));
      setRemaining(r);
      if (r === 0 && !firedRef.current) {
        firedRef.current = true;
        onExpire?.();
        clearInterval(t);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [target, onExpire]);

  const isUp = remaining <= 0;
  const color = isUp
    ? "var(--bl-critical-fg)"
    : remaining < 60
      ? "var(--bl-critical-fg)"
      : "var(--bl-text-primary)";

  return (
    <span
      className={className}
      aria-live="polite"
      data-testid={testId}
      style={{ color }}
    >
      {label ? <span className="text-sm mr-2 text-[var(--bl-text-secondary)]">{label}</span> : null}
      <span className="text-base font-medium tabular-nums">
        {isUp ? "Time is up" : formatCountdown(remaining)}
      </span>
    </span>
  );
}
