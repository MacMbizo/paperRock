import { useEffect, useMemo, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { buildGraph, layout, type Graph } from "../lib/links";
import { useStore } from "../store";

const W = 1000;
const H = 700;
const dim = { color: "var(--fg-dim)" } as const;

export function GraphView() {
  const openNote = useStore((s) => s.openNote);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    ipc
      .linkIndex()
      .then((idx) => setGraph(buildGraph(idx)))
      .catch((e) => setErr(friendlyError(e)));
  }, []);

  const pos = useMemo(() => (graph ? layout(graph.nodes, graph.edges, W, H) : new Map()), [graph]);
  const degree = useMemo(() => {
    const d = new Map<string, number>();
    graph?.edges.forEach((e) => {
      d.set(e.from, (d.get(e.from) ?? 0) + 1);
      d.set(e.to, (d.get(e.to) ?? 0) + 1);
    });
    return d;
  }, [graph]);

  if (err) return <div className="m-6 p-2 rounded text-sm error-box">{err}</div>;
  if (!graph) return <div className="p-6" style={dim}>Loading…</div>;

  const near = (p: string) => hover === p || graph.edges.some((e) => (e.from === hover && e.to === p) || (e.to === hover && e.from === p));
  const orphans = graph.nodes.filter((n) => !degree.has(n)).length;

  return (
    <div className="px-4 py-5 md:px-8 md:py-8">
      <h1 className="text-2xl font-bold mb-1">Graph</h1>
      <p className="text-sm mb-3" style={dim}>
        {graph.nodes.length} notes · {graph.edges.length} links · {orphans} unlinked · {graph.broken.length} broken. Click a note to open it.
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded border" style={{ borderColor: "var(--border)", background: "var(--bg-side)", maxHeight: "70vh" }}>
        {graph.edges.map((e, i) => {
          const a = pos.get(e.from);
          const b = pos.get(e.to);
          if (!a || !b) return null;
          const on = hover && (e.from === hover || e.to === hover);
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={on ? "var(--accent)" : "var(--border)"} strokeWidth={on ? 2 : 1} />;
        })}
        {graph.nodes.map((p) => {
          const c = pos.get(p);
          if (!c) return null;
          const r = 5 + Math.min(8, degree.get(p) ?? 0);
          const dimmed = hover && !near(p);
          return (
            <g key={p} transform={`translate(${c.x},${c.y})`} style={{ cursor: "pointer", opacity: dimmed ? 0.25 : 1 }} onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)} onClick={() => openNote(p)}>
              <circle r={r} fill={degree.has(p) ? "var(--accent)" : "var(--fg-dim)"} />
              <text y={r + 12} textAnchor="middle" fontSize="11" fill="var(--fg)">
                {p.split("/").pop()?.replace(/\.md$/, "")}
              </text>
            </g>
          );
        })}
      </svg>

      {graph.broken.length > 0 && (
        <div className="mt-6 text-sm">
          <div className="font-medium mb-1 text-[var(--danger)]">Broken links</div>
          {graph.broken.map((b, i) => (
            <div key={i}>
              <button className="underline" style={{ color: "var(--accent)" }} onClick={() => openNote(b.from)}>
                {b.from.replace(/\.md$/, "")}
              </button>
              <span style={dim}> → </span>[[{b.target}]]
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
