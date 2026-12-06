import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { listNotifications, markAllNotificationsRead } from "@/services/api";
import { formatRelative } from "@/lib/formatters";
import BLButton from "@/components/ui/BLButton";

/**
 * Notifications bell + dropdown panel. 360px wide, max 10 items, rose dot on
 * the bell when there are unread items. Escape / outside click closes it.
 */
export default function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);

  const unread = items.some((n) => !n.read);

  useEffect(() => {
    let active = true;
    setLoading(true);
    listNotifications()
      .then((xs) => {
        if (active) setItems(xs.slice(0, 10));
      })
      .catch(() => {})
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function onDoc(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    function onKey(e) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  async function onMarkAll() {
    await markAllNotificationsRead();
    setItems((xs) => xs.map((n) => ({ ...n, read: true })));
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label="Notifications"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative h-10 w-10 rounded-[10px] inline-flex items-center justify-center text-[var(--bl-text-primary)] hover:bg-[var(--bl-rose-tint)] bl-transition"
        data-testid="nav-bell-btn"
      >
        <Bell className="h-5 w-5" strokeWidth={1.5} />
        {unread ? (
          <span
            className="absolute top-2 right-2 h-2 w-2 rounded-full"
            style={{ backgroundColor: "var(--bl-drop)" }}
            aria-hidden="true"
          />
        ) : null}
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Notifications"
          className="absolute right-0 top-12 w-[360px] max-w-[92vw] bg-[var(--bl-surface)] border border-[var(--bl-border)] rounded-[12px] overflow-hidden bl-fade-in"
          style={{ boxShadow: "var(--bl-shadow)" }}
          data-testid="notifications-panel"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--bl-border)]">
            <h3 className="text-sm font-medium">Notifications</h3>
            {unread ? (
              <button
                type="button"
                onClick={onMarkAll}
                className="text-[13px] text-[var(--bl-primary)] hover:underline"
                data-testid="notifications-mark-all"
              >
                Mark all as read
              </button>
            ) : null}
          </div>
          <div className="max-h-[360px] overflow-auto">
            {loading ? (
              <div className="p-6 text-center text-sm text-[var(--bl-text-secondary)]">
                Loading…
              </div>
            ) : items.length === 0 ? (
              <div className="p-8 text-center text-sm text-[var(--bl-text-secondary)]">
                You are all caught up.
              </div>
            ) : (
              items.map((n) => (
                <div
                  key={n.id}
                  className="flex items-start gap-3 px-4 py-3 border-b border-[var(--bl-border)] last:border-b-0"
                >
                  <span
                    className={`mt-1 h-2 w-2 rounded-full shrink-0 ${n.read ? "bg-transparent" : ""}`}
                    style={{ backgroundColor: n.read ? "transparent" : "var(--bl-drop)" }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-[var(--bl-text-primary)]">
                      {n.text}
                    </p>
                    <p className="text-[13px] text-[var(--bl-text-secondary)]">
                      {formatRelative(n.at)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="px-4 py-2 border-t border-[var(--bl-border)] text-right">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="text-[13px] text-[var(--bl-primary)] hover:underline"
              data-testid="notifications-view-all"
            >
              View all
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
