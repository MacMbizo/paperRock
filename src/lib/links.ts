import type { LinkEntry } from "./ipc";

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const stemOf = (p: string) => p.split("/").pop()!.replace(/\.md$/i, "");

/**
 * Resolve a link target (`Note`, `Folder/Note`, `Note#Heading`, `Note.md`) to a note path.
 * Matching is case-insensitive. A bare name matches by file name anywhere in the workspace; when several
 * notes share it, the one in the linking note's folder wins, then the shallowest, then alphabetical.
 */
export function resolveLink(target: string, paths: string[], from?: string): string | null {
  const t = target.split("#")[0].trim().replace(/\.md$/i, "").toLowerCase();
  if (!t) return null;
  const hits = paths.filter((p) => {
    const noExt = p.replace(/\.md$/i, "").toLowerCase();
    return t.includes("/") ? noExt === t || noExt.endsWith("/" + t) : stemOf(p).toLowerCase() === t;
  });
  if (hits.length <= 1) return hits[0] ?? null;
  const here = from ? dirOf(from) : "";
  return [...hits].sort((a, b) => {
    const sa = dirOf(a) === here ? 0 : 1;
    const sb = dirOf(b) === here ? 0 : 1;
    return sa - sb || a.split("/").length - b.split("/").length || a.localeCompare(b);
  })[0];
}

export interface Graph {
  nodes: string[];
  edges: { from: string; to: string }[];
  /** links whose target does not exist */
  broken: { from: string; target: string }[];
}

export function buildGraph(index: LinkEntry[]): Graph {
  const paths = index.map((e) => e.path);
  const edges: Graph["edges"] = [];
  const broken: Graph["broken"] = [];
  const seen = new Set<string>();
  for (const e of index) {
    for (const target of e.links) {
      const to = resolveLink(target, paths, e.path);
      if (!to) broken.push({ from: e.path, target });
      else if (to !== e.path && !seen.has(e.path + "\n" + to)) {
        seen.add(e.path + "\n" + to);
        edges.push({ from: e.path, to });
      }
    }
  }
  return { nodes: paths, edges, broken };
}

/** Notes that link to `path`. */
export function backlinksOf(graph: Graph, path: string): string[] {
  return graph.edges.filter((e) => e.to === path).map((e) => e.from).sort((a, b) => a.localeCompare(b));
}

/** Broken link targets inside one note. */
export function brokenIn(graph: Graph, path: string): string[] {
  return graph.broken.filter((b) => b.from === path).map((b) => b.target);
}

/**
 * Small force-directed layout (repulsion between all nodes, springs along edges, gentle pull to centre).
 * Deterministic: nodes start on a circle, so the same graph always lays out the same way.
 */
export function layout(nodes: string[], edges: { from: string; to: string }[], w = 1000, h = 700, iterations = 250): Map<string, { x: number; y: number }> {
  const n = nodes.length;
  const pos = nodes.map((_, i) => ({ x: w / 2 + (Math.cos((2 * Math.PI * i) / Math.max(n, 1)) * w) / 3, y: h / 2 + (Math.sin((2 * Math.PI * i) / Math.max(n, 1)) * h) / 3 }));
  const idx = new Map(nodes.map((p, i) => [p, i]));
  const links = edges.flatMap((e) => (idx.has(e.from) && idx.has(e.to) ? [[idx.get(e.from)!, idx.get(e.to)!] as const] : []));
  const k = Math.sqrt((w * h) / Math.max(n, 1)) * 0.6;
  for (let it = 0; it < iterations; it++) {
    const temp = 1 - it / iterations;
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        const d2 = dx * dx + dy * dy || 0.01;
        const f = (k * k) / d2;
        dx *= f;
        dy *= f;
        disp[i].x += dx;
        disp[i].y += dy;
        disp[j].x -= dx;
        disp[j].y -= dy;
      }
    }
    for (const [a, b] of links) {
      const dx = pos[a].x - pos[b].x;
      const dy = pos[a].y - pos[b].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = (d - k) / (k * 8);
      disp[a].x -= dx * f;
      disp[a].y -= dy * f;
      disp[b].x += dx * f;
      disp[b].y += dy * f;
    }
    for (let i = 0; i < n; i++) {
      disp[i].x += (w / 2 - pos[i].x) * 0.01;
      disp[i].y += (h / 2 - pos[i].y) * 0.01;
      const len = Math.sqrt(disp[i].x ** 2 + disp[i].y ** 2) || 1;
      const step = Math.min(len, 30 * temp + 1);
      pos[i].x = Math.min(w - 30, Math.max(30, pos[i].x + (disp[i].x / len) * step));
      pos[i].y = Math.min(h - 30, Math.max(30, pos[i].y + (disp[i].y / len) * step));
    }
  }
  return new Map(nodes.map((p, i) => [p, pos[i]]));
}

export interface Suggestion {
  /** text to put inside [[...]] */
  target: string;
  /** shown in the list */
  label: string;
  isNew?: boolean;
}

/**
 * Autocomplete candidates for `[[query`. Uses the bare note name unless another note shares it
 * (then the folder-qualified path, so the link stays unambiguous). Offers "create" for an unknown name.
 */
export function suggestTargets(paths: string[], query: string, limit = 8): Suggestion[] {
  const q = query.trim().toLowerCase();
  const noExt = (p: string) => p.replace(/\.md$/i, "");
  const counts = new Map<string, number>();
  for (const p of paths) counts.set(stemOf(p).toLowerCase(), (counts.get(stemOf(p).toLowerCase()) ?? 0) + 1);
  const hits = paths
    .filter((p) => !q || noExt(p).toLowerCase().includes(q))
    .sort((a, b) => {
      const sa = stemOf(a).toLowerCase().startsWith(q) ? 0 : 1;
      const sb = stemOf(b).toLowerCase().startsWith(q) ? 0 : 1;
      return sa - sb || a.localeCompare(b);
    })
    .slice(0, limit)
    .map((p) => ({ target: (counts.get(stemOf(p).toLowerCase()) ?? 0) > 1 ? noExt(p) : stemOf(p), label: noExt(p) }));
  const exact = paths.some((p) => stemOf(p).toLowerCase() === q || noExt(p).toLowerCase() === q);
  return q && !exact ? [...hits, { target: query.trim(), label: `Create “${query.trim()}”`, isNew: true }] : hits;
}
