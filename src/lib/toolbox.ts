import type { HubResource, LibraryItem, SmartIngestPlaybookItem } from "./ipc";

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
