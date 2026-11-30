import type { HubKind, HubRecipeStep, HubResource } from "./ipc";

export const HUB_KINDS: HubKind[] = ["skill", "reference", "library", "tool"];

export const DEFAULT_HUB_STACKS = [
  "UI & Design",
  "3D & Blender",
  "Motion & Video",
  "Reference & Cloning",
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

const KIND_LABELS: Record<HubKind, string> = {
  skill: "Skill repo",
  reference: "Reference specs",
  library: "Component / Motion lib",
  tool: "CLI / Tool",
};

export function parseRecipeTarget(resource: string): { kind: "hub" | "skill" | "agent" | "command"; id: string } {
  const raw = resource.trim();
  const low = raw.toLowerCase();
  if (low.startsWith("skill:")) return { kind: "skill", id: raw.slice(6).trim() };
  if (low.startsWith("agent:")) return { kind: "agent", id: raw.slice(6).trim() };
  if (low.startsWith("command:")) return { kind: "command", id: raw.slice(8).trim() };
  if (low.startsWith("hub:")) return { kind: "hub", id: raw.slice(4).trim() };
  return { kind: "hub", id: raw };
}

export function recipeStepMcpCall(step: HubRecipeStep): string {
  const t = parseRecipeTarget(step.resource);
  if (t.kind === "skill") return `get_skill("${t.id}")`;
  if (t.kind === "agent") return `get_agent("${t.id}")`;
  if (t.kind === "command") return `get_command("${t.id}")`;
  return step.item.trim() ? `hub_get("${t.id}", "${step.item.trim()}")` : `hub_get("${t.id}")`;
}

export function hubKindLabel(kind: HubKind): string {
  return KIND_LABELS[kind] ?? kind;
}

/** Stack counts sorted by frequency descending with General last. */
export function hubStackCounts(items: HubResource[]): { stack: string; count: number; subitems: number }[] {
  const map = new Map<string, { count: number; subitems: number }>();
  for (const item of items) {
    const stack = item.stack.trim() || "General";
    const cur = map.get(stack) ?? { count: 0, subitems: 0 };
    cur.count += 1;
    cur.subitems += item.subitems.length;
    map.set(stack, cur);
  }
  return [...map.entries()]
    .map(([stack, stats]) => ({ stack, ...stats }))
    .sort((a, b) => {
      if (a.stack === "General" && b.stack !== "General") return 1;
      if (b.stack === "General" && a.stack !== "General") return -1;
      return b.count - a.count || a.stack.localeCompare(b.stack);
    });
}

/** Case-insensitive match across Hub resource metadata and all indexed sub-items. */
export function matchesHubQuery(item: HubResource, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (
    [item.slug, item.name, item.stack, item.role, item.description, item.tags.join(" "), item.install_cmd, item.run_cmd]
      .some((f) => f.toLowerCase().includes(q))
  ) {
    return true;
  }
  return item.subitems.some((s) =>
    [s.name, s.title, s.description, s.tags.join(" ")].some((f) => f.toLowerCase().includes(q)),
  );
}

/** Sort Hub resources with pinned first, then alphabetically by name. */
export function sortHubResources(items: HubResource[]): HubResource[] {
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name));
}
