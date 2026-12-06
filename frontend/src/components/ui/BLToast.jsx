import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Toast. Top right (top center mobile). Max 3 visible, 4s auto dismiss
 * (errors stay until closed). 200ms fade.
 */

const ToastCtx = createContext(null);

const VARIANT_STYLES = {
  success: {
    icon: CheckCircle2,
    fg: "var(--bl-healthy-fg)",
    bg: "var(--bl-healthy-bg)",
    role: "status",
  },
  error: {
    icon: AlertTriangle,
    fg: "var(--bl-critical-fg)",
    bg: "var(--bl-critical-bg)",
    role: "alert",
  },
  info: {
    icon: Info,
    fg: "var(--bl-neutral-fg)",
    bg: "var(--bl-neutral-bg)",
    role: "status",
  },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const remove = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
  }, []);

  const push = useCallback(
    (variant, message) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((list) => {
        const next = [...list, { id, variant, message }];
        // Keep max 3 visible — drop the oldest.
        return next.slice(-3);
      });
      if (variant !== "error") {
        const timer = setTimeout(() => remove(id), 4000);
        timers.current.set(id, timer);
      }
      return id;
    },
    [remove],
  );

  const api = useMemo(
    () => ({
      success: (msg) => push("success", msg),
      error: (msg) => push("error", msg),
      info: (msg) => push("info", msg),
    }),
    [push],
  );

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-4 left-1/2 -translate-x-1/2 sm:left-auto sm:right-4 sm:translate-x-0 z-[60] flex flex-col gap-2 w-[min(92vw,360px)]"
      >
        {toasts.map((t) => {
          const { icon: Icon, fg, bg, role } = VARIANT_STYLES[t.variant];
          return (
            <div
              key={t.id}
              role={role}
              className={cn(
                "bl-toast-in bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[10px] px-3 py-2.5 flex items-start gap-2",
              )}
              style={{ boxShadow: "var(--bl-shadow)" }}
              data-testid={`toast-${t.variant}`}
            >
              <span
                className="inline-flex items-center justify-center h-6 w-6 rounded-full"
                style={{ backgroundColor: bg, color: fg }}
              >
                <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </span>
              <p className="flex-1 text-sm text-[var(--bl-text-primary)]">{t.message}</p>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => remove(t.id)}
                className="h-6 w-6 inline-flex items-center justify-center rounded-[6px] text-[var(--bl-text-secondary)] hover:bg-[var(--bl-rose-tint)]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) {
    // Fail-soft: in tree-stripped previews just no-op instead of crashing.
    return {
      success: () => {},
      error: () => {},
      info: () => {},
    };
  }
  return ctx;
}
