import React from "react";

/**
 * BloodLinkLogo. Inline SVG mark (drop + white plus + teal circle) and wordmark.
 * sizes: "sm" (mark 28h, wordmark 20) | "lg" (mark 56h, wordmark 36).
 * Always on light backgrounds. Use mark alone as favicon.
 */
export default function BloodLinkLogo({
  size = "sm",
  showWordmark = true,
  className,
  "data-testid": testId,
}) {
  const markHeight = size === "lg" ? 56 : 28;
  const wordSize = size === "lg" ? 36 : 20;
  const gap = size === "lg" ? 12 : 8;

  return (
    <span
      aria-label="BloodLink"
      role="img"
      data-testid={testId || "bloodlink-logo"}
      className={className}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: `${gap}px`,
        lineHeight: 1,
      }}
    >
      <svg
        viewBox="0 0 64 64"
        height={markHeight}
        width={markHeight}
        aria-hidden="true"
        focusable="false"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M32 4C32 4 12 28 12 41a20 20 0 0 0 40 0C52 28 32 4 32 4Z"
          fill="#C95F74"
        />
        <path
          d="M32 29v22"
          stroke="#FFFFFF"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M21 40h22"
          stroke="#FFFFFF"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle cx="51" cy="13" r="4.5" fill="#3F8A8C" />
      </svg>
      {showWordmark && (
        <span
          style={{
            fontFamily:
              'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            fontWeight: 500,
            fontSize: `${wordSize}px`,
            letterSpacing: "-0.01em",
            lineHeight: 1,
          }}
        >
          <span style={{ color: "#C95F74" }}>Blood</span>
          <span style={{ color: "#3F8A8C" }}>Link</span>
        </span>
      )}
    </span>
  );
}
