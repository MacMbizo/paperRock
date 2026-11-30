import { useStore } from "../store";
import { IconButton } from "./icons";

/** Non-intrusive toast stack rendered at the bottom-right so alerts never shift editor content. */
export function ToastHost() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-2 max-w-sm pointer-events-none">
      {toasts.map((t) => {
        const tone = t.kind === "error" ? "var(--danger)" : t.kind === "success" ? "var(--success)" : "var(--accent)";
        return (
          <div
            key={t.id}
            role={t.kind === "error" ? "alert" : "status"}
            aria-live="polite"
            className="pointer-events-auto flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-lg border shadow-lg text-sm"
            style={{ background: "var(--bg)", borderColor: t.kind === "error" ? "var(--danger)" : "var(--border)" }}
          >
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: tone }} aria-hidden="true" />
            <span className="flex-1 min-w-0 break-words">{t.text}</span>
            <IconButton icon="x" size={13} className="!p-1 shrink-0 min-w-6 min-h-6 inline-flex items-center justify-center" label="Dismiss" onClick={() => dismiss(t.id)} />
          </div>
        );
      })}
    </div>
  );
}
