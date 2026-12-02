import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { Icon } from "./icons";

/** Zero-friction modal for dropping any GitHub repo URL, link dump, or local directory into paperRock. */
export function SmartIngestModal({
  open,
  onClose,
  onImported,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
  onToast: (t: { text: string }) => void;
}) {
  const [rawSources, setRawSources] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [summary, setSummary] = useState<ipc.SmartIngestResult | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const run = async () => {
    if (!rawSources.trim()) {
      setErr("Paste one or more GitHub URLs, a link dump, or choose a local folder.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const res = await ipc.hubSmartIngest(rawSources);
      setSummary(res);
      if (res.sources.length > 0) {
        onImported();
        const playbookCount = res.sources.reduce((n, s) => n + s.imported_playbooks.length, 0);
        const kitCount = res.sources.filter((s) => s.route === "toolkit").length;
        const parts: string[] = [];
        if (playbookCount > 0) parts.push(`${playbookCount} playbook(s)`);
        if (kitCount > 0) parts.push(`${kitCount} toolkit(s)`);
        onToast({
          text:
            parts.length > 0
              ? `Classified & added ${parts.join(" and ")} to your Toolbox.`
              : "Scanned sources — playbooks were already up to date.",
        });
        if (res.failed.length === 0) {
          setRawSources("");
        }
      }
    } catch (e) {
      // Preserve user input on error so they can immediately retry or adjust.
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-ingest-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.58)" }}
      onClick={() => !busy && onClose()}
    >
      <div
        className="ui-card w-full max-w-xl p-5 space-y-3.5"
        style={{ background: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="smart-ingest-title" className="text-base font-semibold">
            Add Repositories, Links, or Local Folder
          </h2>
          <button
            type="button"
            disabled={busy}
            className="p-1.5 rounded border hover:bg-[var(--bg-hover)] disabled:opacity-40"
            style={{ borderColor: "var(--border)" }}
            aria-label="Close intake dialog"
            onClick={onClose}
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <p className="text-xs leading-relaxed" style={{ color: "var(--fg-dim)" }}>
          Drop any GitHub URL, pasted resource list, or directory. paperRock inspects each source automatically — skill packs are sorted into matching stacks, while component libraries and DESIGN.md repos are cached locally as Toolkits.
        </p>

        {err && (
          <div role="alert" className="p-2.5 rounded-lg text-xs error-box flex items-center justify-between gap-2">
            <span>{err}</span>
            <button
              type="button"
              className="px-2 py-0.5 rounded border font-medium shrink-0"
              style={{ borderColor: "currentColor" }}
              onClick={() => void run()}
            >
              Retry
            </button>
          </div>
        )}

        <textarea
          rows={5}
          autoFocus
          className="w-full p-2.5 rounded-lg border bg-transparent outline-none font-mono text-xs"
          style={{ borderColor: "var(--border-strong)" }}
          placeholder={"https://github.com/pbakaus/impeccable\nhttps://github.com/DavidHDev/react-bits\nC:\\path\\to\\skills-folder"}
          value={rawSources}
          onChange={(e) => setRawSources(e.target.value)}
        />

        {summary && (
          <div className="rounded-lg border p-3 space-y-1.5 text-xs max-h-48 overflow-y-auto" style={{ borderColor: "var(--border)", background: "var(--bg-surface-2)" }}>
            <div className="font-semibold">
              Classification summary ({summary.sources.length} source(s) · {summary.recipes_count} recipe(s))
            </div>
            {summary.sources.map((s) => (
              <div key={s.source} className="py-1 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: "var(--border)" }}>
                <span className="font-mono truncate max-w-[16rem]">{s.source}</span>
                <span style={{ color: "var(--mint)" }}>
                  {s.route === "toolkit"
                    ? `Toolkit (${s.stack}) · ${s.subitem_count} sub-items`
                    : `${s.imported_playbooks.length} playbook(s) (${s.skipped_duplicates} skipped)`}
                </span>
              </div>
            ))}
            {summary.failed.map((f) => (
              <div key={f.source} className="py-1 border-t" style={{ borderColor: "var(--border)", color: "var(--danger)" }}>
                Failed: {f.source} — {f.reason}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            className="px-3 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)] disabled:opacity-40"
            style={{ borderColor: "var(--border-strong)" }}
            onClick={async () => {
              const dir = await openDialog({ directory: true, title: "Choose repository or skill folder" });
              if (typeof dir === "string" && dir) {
                setRawSources((prev) => (prev.trim() ? `${prev.trim()}\n${dir}` : dir));
              }
            }}
          >
            Browse folder…
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              className="px-3 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)] disabled:opacity-40"
              style={{ borderColor: "var(--border)" }}
              onClick={onClose}
            >
              Close
            </button>
            <button
              type="button"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-on-accent disabled:opacity-50"
              style={{ background: "var(--accent)" }}
              onClick={() => void run()}
            >
              {busy ? "Inspecting & classifying…" : "Analyze & Add"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
