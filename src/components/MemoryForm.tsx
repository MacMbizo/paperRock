import { useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { TYPES, TYPE_LABELS, blankMemory, defaultShare, newMemoryProblem, parseTags } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const border = { borderColor: "var(--border)" } as const;

/** Write a memory yourself. It is saved straight away as "user-stated". */
export function MemoryForm({ scope = "global", type = "preference", onCreated, onCancel }: {
  scope?: string;
  type?: string;
  onCreated: () => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState(() => blankMemory(scope, type));
  const [err, setErr] = useState("");
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const submit = async () => {
    const problem = newMemoryProblem(f);
    if (problem) return setErr(problem);
    try {
      await ipc.memoryCreate({ ...f, tags: parseTags(f.tagText) });
      onCreated();
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  return (
    <div className="rounded border p-3 mb-3 text-sm" style={border}>
      <div className="font-medium mb-2">New memory</div>
      {err && <div className="mb-2 p-2 rounded text-xs error-box">{err}</div>}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs" style={dim}>Name
          <input className={field} style={border} value={f.name} autoFocus onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="text-xs" style={dim}>Type
          <select className={field} style={border} value={f.type} onChange={(e) => set({ type: e.target.value, share: defaultShare(e.target.value) })}>
            {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
          </select>
        </label>
      </div>
      <label className="block text-xs mt-2" style={dim}>One-line description
        <input className={field} style={border} value={f.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <label className="block text-xs mt-2" style={dim}>Details (the fact, why it matters, how to apply it)
        <textarea className={field} style={border} rows={4} value={f.body} onChange={(e) => set({ body: e.target.value })} />
      </label>
      {f.type === "lesson" && (
        <label className="block text-xs mt-2" style={dim}>When does this apply? (trigger)
          <input className={field} style={border} placeholder="e.g. when editing TypeScript" value={f.trigger} onChange={(e) => set({ trigger: e.target.value })} />
        </label>
      )}
      <div className="grid grid-cols-3 gap-2 mt-2">
        <label className="text-xs" style={dim}>Scope
          <input className={field} style={border} value={f.scope} onChange={(e) => set({ scope: e.target.value })} />
        </label>
        <label className="text-xs" style={dim}>Shown to agents
          <select className={field} style={border} value={f.share} onChange={(e) => set({ share: e.target.value })}>
            <option value="any">Any agent</option>
            <option value="local-only">Local models only</option>
            <option value="never">Never</option>
          </select>
        </label>
        <label className="text-xs" style={dim}>Attention
          <select className={field} style={border} value={f.surface} onChange={(e) => set({ surface: e.target.value })}>
            <option value="always">Watch-out (flag changes)</option>
            <option value="digest">Periodic review</option>
            <option value="silent">Silent</option>
          </select>
        </label>
      </div>
      <div className="flex gap-2 mt-3">
        <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={submit}>Save</button>
        <button className="px-3 py-1 text-sm" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
