import type { Proposal } from "./ipc";
import type { TreeNode } from "./ipc";

export interface Pick {
  summary: boolean;
  tags: boolean;
  category: boolean;
}

export const ALL: Pick = { summary: true, tags: true, category: true };

const asTags = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? [v] : []);

/** Tags after merging: existing ones keep their order, new suggestions are appended. */
export function mergeTags(existing: unknown, suggested: string[]): string[] {
  const out = asTags(existing);
  for (const t of suggested) if (!out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  return out;
}

/** Fields that would change if the proposal were applied (used to render the approve-diff). */
export function changes(data: Record<string, unknown>, p: Proposal): { key: keyof Pick; before: string; after: string }[] {
  const rows: { key: keyof Pick; before: string; after: string }[] = [];
  if (p.summary && p.summary !== data.summary) rows.push({ key: "summary", before: String(data.summary ?? ""), after: p.summary });
  const merged = mergeTags(data.tags, p.tags);
  if (merged.join(",") !== asTags(data.tags).join(",")) rows.push({ key: "tags", before: asTags(data.tags).join(", "), after: merged.join(", ") });
  if (p.category && p.category !== data.category) rows.push({ key: "category", before: String(data.category ?? ""), after: p.category });
  return rows;
}

/** Apply only the approved parts; unknown keys and key order are preserved. */
export function applyProposal(data: Record<string, unknown>, p: Proposal, pick: Pick): Record<string, unknown> {
  const out = { ...data };
  if (pick.summary && p.summary) out.summary = p.summary;
  if (pick.tags && p.tags.length) out.tags = mergeTags(data.tags, p.tags);
  if (pick.category && p.category) out.category = p.category;
  return out;
}

/** Folder names (relative paths) the model may choose a category from. */
export function categoryNames(tree: TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (nodes: TreeNode[]) => {
    for (const n of nodes) {
      if (!n.is_dir) continue;
      out.push(n.name);
      walk(n.children);
    }
  };
  walk(tree);
  return [...new Set(out)];
}
