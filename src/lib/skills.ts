import type { LibraryItem, LibraryKind } from "./ipc";

/** "Skill" / "Agent" / "Command" for badges and messages. */
export function kindLabel(kind: LibraryKind): string {
  return kind === "skills" ? "Skill" : kind === "commands" ? "Command" : "Agent";
}

/** "skill" / "agent" / "command": the prefix used in memory links (`skill:<name>`). */
export function kindSingular(kind: LibraryKind): string {
  return kind === "skills" ? "skill" : kind === "commands" ? "command" : "agent";
}

/** The MCP call an AI uses to load this item. */
export function mcpCallFor(item: Pick<LibraryItem, "kind" | "name">): string {
  const fn = item.kind === "skills" ? "get_skill" : item.kind === "commands" ? "get_command" : "get_agent";
  return `${fn}("${item.name}")`;
}

export const DEFAULT_CATEGORIES = [
  "UI & Design",
  "AI & Agents",
  "Backend & APIs",
  "Architecture & Review",
  "Testing & QA",
  "Security & Compliance",
  "DevOps & Cloud",
  "Data & Research",
  "Product & Marketing",
  "General",
] as const;

export type SkillSort = "pinned-az" | "updated" | "revisions" | "linked" | "name-za";

/** Case-insensitive match across name, description, category, tags, and body.
 * Each word of the query must appear somewhere ("data analysis" finds "senior-data-scientist … analytics"). */
export function matchesSkillQuery(item: LibraryItem, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [item.name, item.description, item.category, item.tags.join(" "), item.body].join("\n").toLowerCase();
  return words.every((w) => hay.includes(w) || (w.length > 5 && hay.includes(w.slice(0, Math.max(5, w.length - 3)))));
}

/** Distinct categories present in `items` with item counts, sorted by count descending (with General last). */
export function categoryCounts(items: LibraryItem[]): { category: string; count: number }[] {
  const map = new Map<string, number>();
  for (const item of items) {
    const cat = item.category.trim() || "General";
    map.set(cat, (map.get(cat) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => {
      if (a.category === "General" && b.category !== "General") return 1;
      if (b.category === "General" && a.category !== "General") return -1;
      return b.count - a.count || a.category.localeCompare(b.category);
    });
}

/** Sort skills according to the chosen order, always keeping tie-breaks deterministic. */
export function sortSkills(
  items: LibraryItem[],
  sort: SkillSort,
  linkCountOf: (item: LibraryItem) => number,
): LibraryItem[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sort === "name-za") {
      return b.name.localeCompare(a.name) || a.kind.localeCompare(b.kind);
    }
    if (sort === "updated") {
      return (
        b.updated.localeCompare(a.updated) ||
        Number(b.pinned) - Number(a.pinned) ||
        a.name.localeCompare(b.name)
      );
    }
    if (sort === "revisions") {
      return (
        Math.max(1, b.revision || 1) - Math.max(1, a.revision || 1) ||
        Number(b.synthesized) - Number(a.synthesized) ||
        b.updated.localeCompare(a.updated) ||
        a.name.localeCompare(b.name)
      );
    }
    if (sort === "linked") {
      return (
        linkCountOf(b) - linkCountOf(a) ||
        Number(b.pinned) - Number(a.pinned) ||
        a.name.localeCompare(b.name)
      );
    }
    // "pinned-az" default: pinned first, then synthesized skills, then A-Z
    return (
      Number(b.pinned) - Number(a.pinned) ||
      Number(b.synthesized) - Number(a.synthesized) ||
      a.name.localeCompare(b.name) ||
      a.kind.localeCompare(b.kind)
    );
  });
  return copy;
}

/** Group already-sorted skills: Pinned first, then Synthesized from Memory, then remaining items by domain category. */
export function groupSkillsByCategory(items: LibraryItem[]): { category: string; items: LibraryItem[] }[] {
  const groups: { category: string; items: LibraryItem[] }[] = [];
  const pinned = items.filter((i) => i.pinned);
  if (pinned.length > 0) {
    groups.push({ category: "Pinned", items: pinned });
  }
  const synth = items.filter((i) => i.synthesized);
  if (synth.length > 0) {
    groups.push({ category: "Synthesized", items: synth });
  }
  const byCat = new Map<string, LibraryItem[]>();
  for (const item of items) {
    if (item.synthesized) continue;
    const cat = item.category.trim() || "General";
    const list = byCat.get(cat) ?? [];
    list.push(item);
    byCat.set(cat, list);
  }
  const orderedCats = [...byCat.entries()].sort((a, b) => {
    if (a[0] === "General" && b[0] !== "General") return 1;
    if (b[0] === "General" && a[0] !== "General") return -1;
    return b[1].length - a[1].length || a[0].localeCompare(b[0]);
  });
  for (const [category, list] of orderedCats) {
    groups.push({ category, items: list });
  }
  return groups;
}

/** Aggregate growth metrics across synthesized skills so users can monitor evolution over time. */
export function synthesizedGrowthStats(
  items: LibraryItem[],
  linkCountOf: (item: LibraryItem) => number,
): { total: number; totalRevisions: number; evolvedCount: number; linkedMemories: number } {
  const synth = items.filter((i) => i.synthesized);
  return {
    total: synth.length,
    totalRevisions: synth.reduce((acc, i) => acc + Math.max(1, i.revision || 1), 0),
    evolvedCount: synth.filter((i) => (i.revision || 1) > 1).length,
    linkedMemories: synth.reduce((acc, i) => acc + linkCountOf(i), 0),
  };
}
