import { useEffect, useRef, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { joinFrontmatter, splitFrontmatter } from "../lib/frontmatter";
import { ALL, applyProposal, categoryNames, changes, type Pick } from "../lib/ai";
import { useStore } from "../store";

interface Item {
  path: string;
  data: Record<string, unknown>;
  body: string;
  proposal?: ipc.Proposal;
  error?: string;
  pick: Pick;
  selected: boolean;
}

const dim = { color: "var(--fg-dim)" } as const;

/** Queue every note in a folder through the AI, then let the user approve each change before anything is written. */
export function BatchOrganise({ dir }: { dir: string }) {
  const tree = useStore((s) => s.tree);
  const [items, setItems] = useState<Item[]>([]);
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const cancel = useRef(false);

  useEffect(() => {
    ipc
      .readFolderNotes(dir)
      .then((files) =>
        setItems(
          files.map((f) => {
            const { data, body } = splitFrontmatter(f.content);
            return { path: f.path, data, body, pick: ALL, selected: true };
          }),
        ),
      )
      .catch((e) => setMsg(friendlyError(e)));
  }, [dir]);

  const run = async () => {
    const todo = items.filter((i) => !onlyMissing || !i.data.summary);
    if (!todo.length) return setMsg("Nothing to process (every note already has a summary).");
    cancel.current = false;
    setRunning(true);
    setMsg(null);
    setDone(0);
    setTotal(todo.length);
    const cats = categoryNames(tree);
    for (const it of todo) {
      if (cancel.current) break;
      let patch: Partial<Item>;
      try {
        const tags = Array.isArray(it.data.tags) ? it.data.tags.map(String) : [];
        patch = { proposal: await ipc.aiPropose(it.body, tags, cats), error: undefined };
      } catch (e) {
        patch = { error: String(e), proposal: undefined };
      }
      setItems((all) => all.map((x) => (x.path === it.path ? { ...x, ...patch } : x)));
      setDone((d) => d + 1);
    }
    setRunning(false);
  };

  const apply = async () => {
    let n = 0;
    try {
      for (const it of items) {
        if (!it.selected || !it.proposal) continue;
        await ipc.writeNote(it.path, joinFrontmatter(applyProposal(it.data, it.proposal, it.pick), it.body));
        n++;
      }
      setMsg(`Applied changes to ${n} note(s).`);
      const files = await ipc.readFolderNotes(dir);
      setItems(
        files.map((f) => {
          const { data, body } = splitFrontmatter(f.content);
          return { path: f.path, data, body, pick: ALL, selected: true };
        }),
      );
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const ready = items.filter((i) => i.proposal && changes(i.data, i.proposal).length > 0);

  return (
    <div className="px-4 py-5 md:px-8 md:py-8 max-w-4xl">
      <h1 className="text-2xl font-bold mb-1">Organise “{dir}”</h1>
      <p className="text-sm mb-4" style={dim}>
        Suggestions are generated for each note; nothing is written until you review and press Apply.
      </p>
      <div className="flex items-center gap-3 mb-4 text-sm">
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> only notes without a summary
        </label>
        <button className="px-3 py-1 rounded text-on-accent disabled:opacity-50" style={{ background: "var(--accent)" }} disabled={running} onClick={run}>
          {running ? `Working… ${done}/${total}` : `Suggest for ${items.filter((i) => !onlyMissing || !i.data.summary).length} notes`}
        </button>
        {running && <button className="px-2 py-1" onClick={() => (cancel.current = true)}>Stop</button>}
        {ready.length > 0 && !running && (
          <button className="px-3 py-1 rounded border ml-auto" style={{ borderColor: "var(--border)" }} onClick={apply}>
            Apply {ready.filter((i) => i.selected).length} selected
          </button>
        )}
      </div>
      {msg && <div className="mb-3 text-sm" style={dim}>{msg}</div>}
      {items.map((it) => {
        const rows = it.proposal ? changes(it.data, it.proposal) : [];
        return (
          <div key={it.path} className="border-b py-2 text-sm" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-2">
              {rows.length > 0 && <input type="checkbox" checked={it.selected} onChange={(e) => setItems((all) => all.map((x) => (x.path === it.path ? { ...x, selected: e.target.checked } : x)))} />}
              <span className="font-medium">{it.path.split("/").pop()}</span>
              {it.error && <span className="text-[var(--danger)]">{it.error}</span>}
              {it.proposal && rows.length === 0 && <span style={dim}>no changes</span>}
            </div>
            {rows.map((r) => (
              <div key={r.key} className="ml-6">
                <span style={dim}>{r.key}: </span>
                {r.before && <span className="line-through mr-2" style={dim}>{r.before}</span>}
                <span style={{ color: "#30a46c" }}>{r.after}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
