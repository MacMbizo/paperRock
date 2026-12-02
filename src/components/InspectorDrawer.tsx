import { useEffect, type ReactNode } from "react";
import { Icon } from "./icons";

/** Reusable right-hand slide-over inspector drawer shared across Toolbox, Inbox, and Memory views. */
export function InspectorDrawer({
  open,
  label,
  badge,
  onClose,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
  headerCard,
  headerExtra,
  tabs,
  activeTab,
  onTabChange,
  children,
}: {
  open: boolean;
  label: string;
  badge?: string;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  headerCard?: ReactNode;
  headerExtra?: ReactNode;
  tabs?: { id: string; label: string }[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <aside
      role="dialog"
      aria-label={label}
      className="w-full md:w-[410px] shrink-0 border-l flex flex-col min-h-0"
      style={{ background: "var(--bg-side)", borderColor: "var(--border-strong)" }}
    >
      <div className="p-4 border-b space-y-3 shrink-0" style={{ borderColor: "var(--border)" }}>
        <div className="flex items-center justify-between gap-2 text-xs">
          {badge ? (
            <span className="px-2 py-0.5 rounded font-medium" style={{ background: "var(--bg-surface-2)", color: "var(--fg-dim)" }}>
              {badge}
            </span>
          ) : (
            <span className="font-medium" style={{ color: "var(--fg-dim)" }}>{label}</span>
          )}
          <div className="flex items-center gap-1 ml-auto">
            {onPrev && (
              <button
                type="button"
                disabled={!hasPrev}
                title="Previous item (↑)"
                aria-label="Previous item"
                className="p-1.5 rounded border hover:bg-[var(--bg-hover)] disabled:opacity-35"
                style={{ borderColor: "var(--border)" }}
                onClick={onPrev}
              >
                <Icon name="arrowUp" size={12} />
              </button>
            )}
            {onNext && (
              <button
                type="button"
                disabled={!hasNext}
                title="Next item (↓)"
                aria-label="Next item"
                className="p-1.5 rounded border hover:bg-[var(--bg-hover)] disabled:opacity-35"
                style={{ borderColor: "var(--border)" }}
                onClick={onNext}
              >
                <Icon name="arrowDown" size={12} />
              </button>
            )}
            <button
              type="button"
              title="Close inspector (Esc)"
              aria-label="Close inspector"
              className="p-1.5 rounded border hover:bg-[var(--bg-hover)]"
              style={{ borderColor: "var(--border)" }}
              onClick={onClose}
            >
              <Icon name="x" size={12} />
            </button>
          </div>
        </div>

        {headerCard}
        {headerExtra}
      </div>

      {tabs && tabs.length > 0 && onTabChange && (
        <div className="px-4 pt-2 border-b flex items-center gap-4 text-xs shrink-0" style={{ borderColor: "var(--border)" }}>
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className="pb-2 border-b-2 transition-colors"
                style={{
                  borderColor: active ? "var(--accent)" : "transparent",
                  color: active ? "var(--fg)" : "var(--fg-dim)",
                  fontWeight: active ? 600 : 400,
                }}
                onClick={() => onTabChange(t.id)}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">{children}</div>
    </aside>
  );
}
