import React, { useEffect, useState } from "react";
import { formatRelative } from "@/lib/formatters";

/**
 * FreshnessLabel. Colored dot + text "Updated 6 min ago".
 * teal under 15min, amber 15–60min, rose over 60min. Re-renders every 30s.
 */
export default function FreshnessLabel({ updatedAt, label = "Updated", "data-testid": testId }) {
  const [, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30 * 1000);
    return () => clearInterval(t);
  }, []);

  if (!updatedAt) return null;
  const diffMin = Math.max(0, (Date.now() - new Date(updatedAt).getTime()) / 60000);
  let dotColor = "var(--bl-teal)";
  if (diffMin > 60) dotColor = "var(--bl-drop)";
  else if (diffMin > 15) dotColor = "var(--bl-amber)";

  return (
    <span
      className="inline-flex items-center gap-1.5 text-[13px] text-[var(--bl-text-secondary)]"
      data-testid={testId}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: dotColor }}
      />
      <span>{label} {formatRelative(updatedAt)}</span>
    </span>
  );
}
