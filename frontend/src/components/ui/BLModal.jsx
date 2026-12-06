import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Modal. Centered, 520px max, fade 200ms, focus trap, Esc closes.
 * Backdrop click closes except when `confirmDestructive` is true.
 */
export default function BLModal({
  open,
  onClose,
  title,
  children,
  footer,
  confirmDestructive = false,
  "data-testid": testId,
}) {
  const panelRef = useRef(null);
  const previouslyFocused = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    previouslyFocused.current = document.activeElement;
    document.body.style.overflow = "hidden";
    const panel = panelRef.current;
    // Focus first focusable element in the panel.
    const focusables = panel?.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    (focusables?.[0] || panel)?.focus?.();

    function onKey(e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      } else if (e.key === "Tab" && focusables && focusables.length) {
        const list = Array.from(focusables);
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previouslyFocused.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bl-modal-title"
      data-testid={testId}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bl-fade-in"
      style={{ backgroundColor: "rgba(58,46,52,0.45)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !confirmDestructive) onClose?.();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          "w-full max-w-[520px] bg-[var(--bl-surface)] rounded-[12px] border border-[var(--bl-border)] p-6 outline-none",
        )}
        style={{ boxShadow: "var(--bl-shadow)" }}
      >
        <div className="flex items-start justify-between gap-4 mb-3">
          <h2
            id="bl-modal-title"
            className="text-[20px] leading-7 font-medium text-[var(--bl-text-primary)]"
          >
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="h-9 w-9 rounded-[10px] inline-flex items-center justify-center text-[var(--bl-text-secondary)] hover:bg-[var(--bl-rose-tint)] bl-transition"
            data-testid={testId ? `${testId}-close` : undefined}
          >
            <X className="h-5 w-5" strokeWidth={1.5} />
          </button>
        </div>
        <div className="text-[var(--bl-text-primary)]">{children}</div>
        {footer && (
          <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
