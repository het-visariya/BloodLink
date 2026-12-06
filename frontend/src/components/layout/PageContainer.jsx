import React from "react";
import { cn } from "@/lib/utils";

/**
 * PageContainer centers content, enforces max-width and responsive side padding.
 */
export default function PageContainer({ children, className, as: Tag = "div" }) {
  return (
    <Tag
      className={cn(
        "w-full mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8",
        className,
      )}
    >
      {children}
    </Tag>
  );
}
