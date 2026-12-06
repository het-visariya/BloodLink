import React from "react";
import { cn } from "@/lib/utils";

/**
 * Skeleton block with a slow shimmer. Replaces spinners for page content.
 */
export default function BLSkeleton({ className, style }) {
  return (
    <div
      className={cn("bl-skeleton", className)}
      style={style}
      aria-hidden="true"
    />
  );
}
