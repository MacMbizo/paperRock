import { matchesHubQuery } from "./hub";
import type { HubResource, LibraryItem, SmartIngestPlaybookItem } from "./ipc";
import { kindLabel, matchesSkillQuery } from "./skills";

export type ToolboxTypeFilter = "all" | "recipes" | "toolkits" | "playbooks" | "skills" | "agents" | "commands";
export type ToolboxSort = "upfront" | "name" | "updated";

export type ToolboxRow =
  | {
      id: string;
      source: "hub";
      name: string;
      typeLabel: string;
      stack: string;
      description: string;
      pinned: boolean;
      synthesized: boolean;
      updated: string;
      coverage: string;
      hub: HubResource;
    }
  | {
      id: string;
      source: "skill";
      name: string;
      typeLabel: string;
      stack: string;
      description: string;
      pinned: boolean;
      synthesized: boolean;
      updated: string;
      coverage: string;
      item: LibraryItem;
    };

export interface UnifiedStackCount {
  stack: string;
  total: number;
  playbooks: number;
  toolkits: number;
  subitems: number;
}

/** Normalize legacy stack/category names onto one shared Toolbox taxonomy. */
export function normalizeStackName(raw: string): string {
  const s = raw.trim();
  if (!s) return "General";
  if (s.toLowerCase() === "web ui craft") return "UI & Design";
  return s;
}

/** Merge Vault Playbooks (skills/agents/commands) and Hub Toolkits into unified Stack pill counts. */
export function unifiedStackCounts(
  libraryItems: LibraryItem[],
  hubItems: HubResource[],
): UnifiedStackCount[] {
  const map = new Map<string, { playbooks: number; toolkits: number; subitems: number }>();
  const ensure = (stack: string) => {
    let cur = map.get(stack);
    if (!cur) {
      cur = { playbooks: 0, toolkits: 0, subitems: 0 };
      map.set(stack, cur);
    }
    return cur;
  };

  for (const item of libraryItems) {
    ensure(normalizeStackName(item.category)).playbooks += 1;
  }
  for (const res of hubItems) {
    const entry = ensure(normalizeStackName(res.stack));
    entry.toolkits += 1;
    entry.subitems += res.subitems.length;
  }

  return [...map.entries()]
    .map(([stack, c]) => ({
      stack,
      total: c.playbooks + c.toolkits,
      playbooks: c.playbooks,
      toolkits: c.toolkits,
      subitems: c.subitems,
    }))
    .sort((a, b) => {
      if (a.stack === "General" && b.stack !== "General") return 1;
      if (b.stack === "General" && a.stack !== "General") return -1;
      return b.total - a.total || a.stack.localeCompare(b.stack);
    });
}

/** Aggregate auto-imported playbooks from a Smart Ingest summary into per-stack counts. */
export function summarizePlaybooksByStack(items: SmartIngestPlaybookItem[]): { stack: string; count: number }[] {
  const map = new Map<string, number>();
  for (const item of items) {
    const st = normalizeStackName(item.stack);
    map.set(st, (map.get(st) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([stack, count]) => ({ stack, count }))
    .sort((a, b) => b.count - a.count || a.stack.localeCompare(b.stack));
}

/** Merge Hub Toolkits and Vault Playbooks into one unified, filterable, sortable capability table. */
export function buildToolboxRows({
  libraryItems,
  hubItems,
  stackFilter,
  typeFilter,
  query,
  sortBy,
}: {
  libraryItems: LibraryItem[];
  hubItems: HubResource[];
  stackFilter: string;
  typeFilter: ToolboxTypeFilter;
  query: string;
  sortBy: ToolboxSort;
}): ToolboxRow[] {
  if (typeFilter === "recipes" || stackFilter === "recipes") return [];
  const rows: ToolboxRow[] = [];

  const includeHub = typeFilter === "all" || typeFilter === "toolkits";
  if (includeHub) {
    for (const hub of hubItems) {
      const stack = normalizeStackName(hub.stack);
      if (stackFilter === "active" && !hub.pinned) continue;
      if (stackFilter === "synthesized") continue;
      if (stackFilter !== "all" && stackFilter !== "active" && stackFilter !== stack) continue;
      if (!matchesHubQuery(hub, query)) continue;
      rows.push({
        id: `hub:${hub.slug}`,
        source: "hub",
        name: hub.name,
        typeLabel: "Toolkit",
        stack,
        description: hub.description,
        pinned: hub.pinned,
        synthesized: false,
        updated: hub.updated,
        coverage: hub.subitems.length > 0 ? `${hub.subitems.length} sub-items` : "Cached toolkit",
        hub,
      });
    }
  }

  const includeSkills =
    typeFilter === "all" ||
    typeFilter === "playbooks" ||
    typeFilter === "skills" ||
    typeFilter === "agents" ||
    typeFilter === "commands";
  if (includeSkills) {
    for (const item of libraryItems) {
      if (
        (typeFilter === "skills" || typeFilter === "agents" || typeFilter === "commands") &&
        item.kind !== typeFilter
      ) {
        continue;
      }
      const stack = normalizeStackName(item.category);
      if (stackFilter === "active" && !item.pinned && !item.synthesized) continue;
      if (stackFilter === "synthesized" && !item.synthesized) continue;
      if (stackFilter !== "all" && stackFilter !== "active" && stackFilter !== "synthesized" && stackFilter !== stack) {
        continue;
      }
      if (!matchesSkillQuery(item, query)) continue;
      rows.push({
        id: `skill:${item.kind}:${item.name}`,
        source: "skill",
        name: item.kind === "commands" ? `/${item.name}` : item.name,
        typeLabel: kindLabel(item.kind),
        stack,
        description: item.description,
        pinned: item.pinned,
        synthesized: item.synthesized,
        updated: item.updated,
        coverage: item.synthesized
          ? `Synthesized v${Math.max(1, item.revision || 1)}`
          : item.source === "workspace"
            ? "Project"
            : "Vault",
        item,
      });
    }
  }

  rows.sort((a, b) => {
    if (sortBy === "name") {
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    }
    if (sortBy === "updated") {
      return b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name);
    }
    // "upfront": pinned first, then toolkits/synthesized, then A-Z
    return (
      Number(b.pinned) - Number(a.pinned) ||
      Number(b.synthesized) - Number(a.synthesized) ||
      a.name.localeCompare(b.name)
    );
  });

  return rows;
}

/** Slice rows into deterministic 1-indexed pages. */
export function paginateRows<T>(rows: T[], page: number, pageSize = 25): { items: T[]; page: number; totalPages: number } {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(totalPages, Math.max(1, page));
  const start = (safePage - 1) * pageSize;
  return {
    items: rows.slice(start, start + pageSize),
    page: safePage,
    totalPages,
  };
}
