import { useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { STATUS_LABEL, planSync, type Kind, type PlanItem, type SyncNote } from "../lib/claudeSync";
import { lineDiff } from "../lib/diff";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" };

/** Review-then-apply export of a collection to Claude Code (`~/.claude/agents` or `~/.claude/skills`). */
export function SyncPanel({ kind, notes, onClose }: { kind: Kind; notes: SyncNote[]; onClose: () => void }) {
  const [dir, setDir] = useState("");
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [existing, setExisting] = useState<Record<string, ipc.ClaudeExisting | null>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setDir(await ipc.claudeDir());
      const names = [...new Set(notes.map((n) => String(n.data.name ?? "").trim()).filter((n) => /^[a-z0-9-]+$/.test(n)))];
      const ex: Record<string, ipc.ClaudeExisting | null> = {};
      await Promise.all(names.map(async (n) => (ex[n] = await ipc.claudeRead(kind, n))));
      const p = planSync(kind, notes, ex);
      setExisting(ex);
      setPlan(p);
      setTicked(Object.fromEntries(p.map((i) => [i.note.path, i.selected])));
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = plan?.filter((i) => ticked[i.note.path] && i.status !== "invalid" && i.status !== "unchanged") ?? [];

  const apply = async () => {
    setBusy(true);
    setMsg(null);
    try {
      for (const i of chosen) await ipc.claudeWrite(kind, i.built.name, i.built.content);
      await load();
      setMsg(`Wrote ${chosen.length} file(s). Restart Claude Code sessions to pick up changes.`);
    } catch (e) {
      setMsg(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 rounded border p-3 text-sm" style={{ ...border, background: "var(--bg-side)" }}>
      <div className="flex items-center gap-2 mb-1">
        <span className="font-medium">Sync to Claude Code</span>
        <span className="flex-1" />
        <button className="px-2 py-0.5" onClick={onClose}>Close</button>
      </div>
      <p className="mb-2 text-xs" style={dim}>
        Writes {kind === "agents" ? "agents/<name>.md" : "skills/<name>/SKILL.md"} into <code>{dir}</code>. Nothing is deleted. Files you edited outside paperRock are not ticked.
      </p>

      {!plan && <div style={dim}>Checking…</div>}
      {plan?.length === 0 && <div style={dim}>This collection has no notes yet.</div>}
      {plan?.map((i) => {
        const off = i.status === "invalid" || i.status === "unchanged";
        const ex = existing[i.built.name];
        return (
          <div key={i.note.path} className="py-1 border-b" style={border}>
            <label className="flex items-center gap-2">
              <input type="checkbox" disabled={off} checked={!!ticked[i.note.path] && !off} onChange={(e) => setTicked({ ...ticked, [i.note.path]: e.target.checked })} />
              <span className="font-medium">{i.built.name || i.note.path.split("/").pop()}</span>
              <span style={{ color: i.status === "invalid" ? "var(--danger)" : i.status === "modified-outside" ? "#d9a000" : "var(--fg-dim)" }}>{STATUS_LABEL[i.status]}</span>
              {ex && (i.status === "update" || i.status === "modified-outside") && (
                <button className="underline text-xs" style={dim} onClick={() => setOpen(open === i.note.path ? null : i.note.path)}>
                  {open === i.note.path ? "hide changes" : "show changes"}
                </button>
              )}
            </label>
            {i.built.problems.map((p) => (
              <div key={p} className="ml-6 text-xs text-[var(--danger)]">{p}</div>
            ))}
            {open === i.note.path && ex && (
              <pre className="ml-6 mt-1 max-h-60 overflow-auto rounded p-2 text-xs" style={{ background: "var(--bg)", border: "1px solid var(--border)" }}>
                {lineDiff(ex.content, i.built.content).map((l, n) => (
                  <div key={n} style={{ background: l.type === "del" ? "rgba(229,72,77,0.18)" : l.type === "add" ? "rgba(48,164,108,0.18)" : undefined }}>
                    {l.type === "del" ? "- " : l.type === "add" ? "+ " : "  "}
                    {l.text}
                  </div>
                ))}
              </pre>
            )}
          </div>
        );
      })}

      {plan && plan.length > 0 && (
        <div className="mt-2 flex items-center gap-2">
          <button className="px-3 py-1 rounded text-on-accent disabled:opacity-50" style={{ background: "var(--accent)" }} disabled={busy || chosen.length === 0} onClick={apply}>
            Write {chosen.length} file(s)
          </button>
        </div>
      )}
      {msg && <p className="mt-2 text-xs" style={dim}>{msg}</p>}
    </div>
  );
}
