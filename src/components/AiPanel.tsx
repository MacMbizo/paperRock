import { useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { PROVIDER_LABEL, activeModel, withModel } from "../lib/providers";
import { ALL, applyProposal, categoryNames, changes, type Pick } from "../lib/ai";
import { useStore } from "../store";
import { Icon } from "./icons";

const LABEL: Record<keyof Pick, string> = { summary: "Summary", tags: "Tags", category: "Category" };

/** Suggest summary/tags/category for the open note. Nothing changes until the user approves. */
export function AiPanel({ notePath, onClose }: { notePath: string; onClose?: () => void }) {
  const data = useStore((s) => s.data);
  const body = useStore((s) => s.body);
  const tree = useStore((s) => s.tree);
  const setData = useStore((s) => s.setData);
  const settingsOpen = useStore((s) => s.aiSettingsOpen);
  const [settings, setSettings] = useState<ipc.AiSettings | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ path: string; msg: string } | null>(null);
  const [proposal, setProposal] = useState<{ path: string; data: ipc.Proposal } | null>(null);
  const [pick, setPick] = useState<Pick>(ALL);

  // Reload provider/model choices on mount and after the settings dialog closes.
  useEffect(() => {
    if (settingsOpen) return;
    let live = true;
    ipc
      .getAiSettings()
      .then(async (st) => {
        if (!live) return;
        setSettings(st);
        const list = await ipc.listModels(st).catch(() => [] as string[]);
        if (live) setModels(list);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [settingsOpen]);

  const pickModel = async (m: string) => {
    if (!settings) return;
    const next = withModel(settings, m);
    setSettings(next);
    try {
      await ipc.saveAiSettings(next);
    } catch (e) {
      setErr({ path: notePath, msg: friendlyError(e) });
    }
  };

  const run = async () => {
    const targetPath = notePath;
    setBusy(true);
    setErr(null);
    setProposal(null);
    try {
      const tags = Array.isArray(data.tags) ? data.tags.map(String) : [];
      const result = await ipc.aiPropose(body, tags, categoryNames(tree));
      setProposal({ path: targetPath, data: result });
      setPick(ALL);
    } catch (e) {
      setErr({ path: targetPath, msg: friendlyError(e) });
    } finally {
      setBusy(false);
    }
  };

  const activeProposal = proposal?.path === notePath ? proposal.data : null;
  const activeErr = err?.path === notePath ? err.msg : null;
  const rows = activeProposal ? changes(data, activeProposal) : [];

  return (
    <div className="mb-5 rounded border p-3 text-sm" style={{ borderColor: "var(--border)", background: "var(--bg-side)" }}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="px-2.5 py-1 rounded text-on-accent disabled:opacity-50 inline-flex items-center gap-1.5 text-xs"
          style={{ background: "var(--accent)" }}
          disabled={busy}
          onClick={run}
        >
          <Icon name="wand" size={13} />
          {busy ? "Thinking…" : "Suggest summary & tags"}
        </button>
        {settings && (
          <span className="text-xs" style={{ color: "var(--fg-dim)" }}>
            {PROVIDER_LABEL[settings.provider]} ·{" "}
            {models.length > 0 ? (
              <select aria-label="Model" className="bg-transparent outline-none" value={activeModel(settings)} onChange={(e) => pickModel(e.target.value)} disabled={busy}>
                {!models.includes(activeModel(settings)) && <option value={activeModel(settings)}>{activeModel(settings)}</option>}
                {models.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            ) : (
              activeModel(settings)
            )}
          </span>
        )}
        {onClose && (
          <button type="button" className="ml-auto text-xs px-1.5 py-0.5 rounded hover:bg-[var(--bg-hover)]" style={{ color: "var(--fg-dim)" }} onClick={onClose}>
            Close
          </button>
        )}
      </div>
      {activeErr && <div className="mt-2 p-2 rounded error-box text-xs">{activeErr}</div>}
      {activeProposal && (
        <div className="mt-2.5 pt-2.5 border-t" style={{ borderColor: "var(--border)" }}>
          {rows.length === 0 ? (
            <div className="text-xs" style={{ color: "var(--fg-dim)" }}>No changes suggested.</div>
          ) : (
            rows.map((r) => (
              <label key={r.key} className="flex gap-2 py-1 items-start">
                <input type="checkbox" className="mt-1" checked={pick[r.key]} onChange={(e) => setPick({ ...pick, [r.key]: e.target.checked })} />
                <span>
                  <span className="font-medium">{LABEL[r.key]}</span>
                  {r.before && <span className="block line-through text-xs" style={{ color: "var(--fg-dim)" }}>{r.before}</span>}
                  <span className="block text-xs" style={{ color: "var(--success)" }}>{r.after}</span>
                </span>
              </label>
            ))
          )}
          <div className="flex gap-2 mt-2">
            {rows.length > 0 && (
              <button
                type="button"
                className="px-3 py-1 rounded text-on-accent text-xs"
                style={{ background: "var(--accent)" }}
                onClick={() => {
                  setData(applyProposal(data, activeProposal, pick));
                  setProposal(null);
                }}
              >
                Apply selected
              </button>
            )}
            <button type="button" className="px-2 py-1 text-xs" onClick={() => setProposal(null)}>Dismiss</button>
          </div>
        </div>
      )}
    </div>
  );
}
