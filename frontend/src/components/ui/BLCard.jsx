import React from "react";
import { cn } from "@/lib/utils";

/**
 * Card. 1px border, 12px radius, 20px padding (16px on mobile), light shadow.
 */
export default function BLCard({
  children,
  className,
  as: Tag = "div",
  "data-testid": testId,
  ...rest
}) {
  return (
    <Tag
      data-testid={testId}
      className={cn(
        "bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] p-4 sm:p-5",
        className,
      )}
      style={{ boxShadow: "var(--bl-shadow)" }}
      {...rest}
    >
      {children}
    </Tag>
  );
}
