import { useEffect, useState } from "react";
import * as ipc from "../lib/ipc";
import { backlinksOf, brokenIn, buildGraph, type Graph } from "../lib/links";
import { useStore } from "../store";

const dim = { color: "var(--fg-dim)" } as const;

/** Notes that link here, plus links in this note that point nowhere. Refreshes shortly after you stop typing. */
export function Backlinks({ path }: { path: string }) {
  const body = useStore((s) => s.body);
  const openNote = useStore((s) => s.openNote);
  const openLink = useStore((s) => s.openLink);
  const [graph, setGraph] = useState<Graph | null>(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () =>
        ipc
          .linkIndex()
          .then((idx) => live && setGraph(buildGraph(idx)))
          .catch(() => {}),
      800,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [path, body]);

  if (!graph) return null;
  const back = backlinksOf(graph, path);
  const broken = brokenIn(graph, path);

  return (
    <div className="mt-10 pt-4 border-t text-sm" style={{ borderColor: "var(--border)" }}>
      <div className="font-medium mb-1">Backlinks ({back.length})</div>
      {back.length === 0 && <div style={dim}>No other note links here. Use [[{path.split("/").pop()?.replace(/\.md$/, "")}]] to link to this note.</div>}
      {back.map((p) => (
        <div key={p}>
          <button className="underline" style={{ color: "var(--accent)" }} onClick={() => openNote(p)}>
            {p.replace(/\.md$/, "")}
          </button>
        </div>
      ))}
      {broken.length > 0 && (
        <div className="mt-4">
          <div className="font-medium mb-1 text-[var(--danger)]">Broken links ({broken.length})</div>
          {broken.map((t) => (
            <div key={t}>
              <span className="mr-2">[[{t}]]</span>
              <button className="underline" style={dim} onClick={() => openLink(t)}>
                create note
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
