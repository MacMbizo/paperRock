import type { Commit, LibraryItem, Memory } from "./ipc";
import { kindLabel } from "./skills";
import { TYPE_LABELS, formatOrigin, memoryTitle } from "./memory";

export interface TimelineEvent {
  id: string;
  date: string;
  sortKey: string;
  origin: string;
  originLabel: string;
  kind: "memory" | "skill" | "commit";
  title: string;
  subtitle: string;
  slug?: string;
  skillName?: string;
  mtype?: string;
  scope?: string;
}

const CANONICAL_ORIGINS: Record<string, string> = {
  claude: "claude-code",
  "claude-code": "claude-code",
  gemini: "gemini-cli",
  "gemini-cli": "gemini-cli",
  antigravity: "antigravity",
  cursor: "cursor",
  windsurf: "windsurf",
  vscode: "vscode",
  "visual studio code": "vscode",
  codex: "codex",
  trae: "trae",
  "trae-ai": "trae",
  "trae-ide": "trae",
  app: "user",
  user: "user",
  synthesized: "synthesized",
  "repo-import": "imported",
  imported: "imported",
  mcp: "mcp",
};

/** Canonicalize client origin strings across IDEs and manual edits so attribution groups cleanly. */
export function normalizeOrigin(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) return "unknown";
  return CANONICAL_ORIGINS[clean] ?? clean;
}

export function originDisplayLabel(normOrigin: string): string {
  if (normOrigin === "synthesized") return "Synthesized";
  if (normOrigin === "imported") return "Repo import";
  if (normOrigin === "unknown") return "Unknown";
  return formatOrigin(normOrigin);
}

/** Extract `(via <origin>)` client attribution stamped on vault git commits. */
export function parseCommitOrigin(message: string): string {
  const m = /\(via\s+([^)]+)\)/i.exec(message);
  return m ? normalizeOrigin(m[1]) : "user";
}

/** Counts of memories and vault skills grouped by contributing client/agent origin. */
export function agentContributionCounts(
  memories: Memory[],
  skills: LibraryItem[],
): { origin: string; label: string; count: number }[] {
  const map = new Map<string, number>();
  for (const m of memories) {
    const o = normalizeOrigin(m.origin);
    map.set(o, (map.get(o) ?? 0) + 1);
  }
  for (const s of skills) {
    if (s.source !== "vault") continue;
    const o = normalizeOrigin(s.synthesized ? "synthesized" : s.origin || "user");
    map.set(o, (map.get(o) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([origin, count]) => ({ origin, label: originDisplayLabel(origin), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Merge saved memories, vault skills, and optional git vault commits into a reverse-chronological timeline. */
export function buildAgentTimeline(
  memories: Memory[],
  skills: LibraryItem[],
  commits: Commit[],
  filterOrigin = "all",
): TimelineEvent[] {
  const events: TimelineEvent[] = [];

  for (const m of memories) {
    const origin = normalizeOrigin(m.origin);
    const date = (m.last_confirmed || m.created || "").slice(0, 10);
    events.push({
      id: `mem:${m.slug}`,
      date: date || "unknown",
      sortKey: `${date || "0000-00-00"}T12:00:00`,
      origin,
      originLabel: originDisplayLabel(origin),
      kind: "memory",
      title: memoryTitle(m),
      subtitle: `${TYPE_LABELS[m.mtype] ?? m.mtype} · ${m.scope || "global"}${m.linked.length > 0 ? ` · ${m.linked.length} linked` : ""}`,
      slug: m.slug,
      mtype: m.mtype,
      scope: m.scope,
    });
  }

  for (const s of skills) {
    if (s.source !== "vault") continue;
    const origin = normalizeOrigin(s.synthesized ? "synthesized" : s.origin || "user");
    const date = (s.updated || s.created || "").slice(0, 10);
    events.push({
      id: `lib:${s.kind}:${s.name}`,
      date: date || "unknown",
      sortKey: `${date || "0000-00-00"}T13:00:00`,
      origin,
      originLabel: originDisplayLabel(origin),
      kind: "skill",
      title: `${kindLabel(s.kind)}: ${s.name}`,
      subtitle: `${s.description} · v${Math.max(1, s.revision || 1)} (${s.category || "General"})`,
      skillName: s.name,
    });
  }

  for (const c of commits) {
    const origin = parseCommitOrigin(c.message);
    const date = c.date.slice(0, 10);
    events.push({
      id: `git:${c.hash}`,
      date: date || "unknown",
      sortKey: c.date || `${date || "0000-00-00"}T00:00:00`,
      origin,
      originLabel: originDisplayLabel(origin),
      kind: "commit",
      title: c.message,
      subtitle: `Vault snapshot ${c.short}`,
    });
  }

  const target = filterOrigin === "all" ? null : normalizeOrigin(filterOrigin);
  return events
    .filter((e) => !target || e.origin === target)
    .sort((a, b) => b.sortKey.localeCompare(a.sortKey) || a.id.localeCompare(b.id));
}
