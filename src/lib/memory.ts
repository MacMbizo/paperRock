import type { MemoryHealth, AnalysisResult, Memory, MemoryDigest, MemoryEdit, NewMemory } from "./ipc";

export const TYPE_LABELS: Record<string, string> = {
  decision: "Decisions",
  preference: "Preferences",
  feedback: "Feedback and corrections",
  lesson: "Lessons learned",
  project: "Project context",
  profile: "About you",
  growth: "Growth areas",
  reference: "References",
};
export const TYPES = Object.keys(TYPE_LABELS);

const ORIGIN_MAP: Record<string, string> = {
  "claude-code": "Claude Code",
  claude: "Claude",
  antigravity: "Antigravity",
  "gemini-cli": "Gemini CLI",
  gemini: "Gemini",
  cursor: "Cursor",
  windsurf: "Windsurf",
  codex: "Codex",
  vscode: "VS Code",
  trae: "Trae AI",
  "trae-ai": "Trae AI",
  "trae-ide": "Trae AI",
  user: "You",
  app: "You",
  mcp: "MCP agent",
};

/** Human-readable client/agent label for memory origin attribution. */
export function formatOrigin(origin: string): string {
  const clean = origin.trim();
  if (!clean) return "";
  return ORIGIN_MAP[clean.toLowerCase()] ?? clean;
}

/** Group memories by type in display order, dropping empty groups. */
export function groupByType(items: Memory[]): { type: string; label: string; items: Memory[] }[] {
  return TYPES.map((type) => ({ type, label: TYPE_LABELS[type], items: items.filter((m) => m.mtype === type) })).filter((g) => g.items.length > 0);
}

/** Case-insensitive match on name, description, tags and body. */
export function matchesQuery(m: Memory, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [m.name, m.description, m.tags.join(" "), m.body].some((f) => f.toLowerCase().includes(q));
}

export function toEdit(m: Memory, inbox: boolean): MemoryEdit {
  return {
    slug: m.slug,
    inbox,
    type: m.mtype,
    description: m.description,
    body: m.body,
    scope: m.scope,
    surface: m.surface,
    share: m.share,
    confidence: m.confidence,
    tags: m.tags,
    expires: m.expires,
    trigger: m.trigger,
    nudge: m.nudge,
    cue: m.cue,
    file_globs: m.file_globs,
  };
}

export const parseTags = (s: string): string[] => s.split(",").map((t) => t.trim()).filter(Boolean);

/** How many things want the user's attention: proposals, plus changes once a review is due. */
export function attentionCount(d: MemoryDigest | null): number {
  if (!d) return 0;
  return d.inbox + (d.due ? d.new.length + d.updated.length : 0) + (d.growth_due ? 1 : 0) + (d.focus_due ?? 0);
}

/** A one-line message for changes the user wants flagged straight away (the "always" tier), or null. */
export function alwaysNotice(d: MemoryDigest | null): string | null {
  if (!d || d.always.length === 0) return null;
  const names = d.always.slice(0, 3).join(", ");
  const more = d.always.length > 3 ? ` and ${d.always.length - 3} more` : "";
  return `Memory watch-outs changed: ${names}${more}. Open Agent memory in the sidebar to review.`;
}

export function shareLabel(share: Memory["share"]): string {
  return share === "any" ? "shareable" : share === "local-only" ? "local only" : "never shared";
}

/** One-line description of what is installed in Claude Code, for the Settings panel. */
export function setupSummary(s: { hook: string; claude_md: boolean; error: string | null }): string {
  if (s.hook === "error") return s.error ?? "Claude Code settings could not be read.";
  const hook = s.hook === "current" ? "Session-start briefing: on" : s.hook === "outdated" ? "Session-start briefing: installed, but points at a different copy of paperRock (update it)" : "Session-start briefing: off";
  return `${hook}. Memory instructions in CLAUDE.md: ${s.claude_md ? "on" : "off"}.`;
}

/** Whether the install button should read "Update" rather than "Set up". */
export const needsSetup = (s: { hook: string; claude_md: boolean }): boolean => s.hook !== "current" || !s.claude_md;

export type ScopeKind = "global" | "project" | "domain";

/** Split a scope ("global", "project:name", "domain:area") into a kind and a name, for the scope picker. */
export function splitScope(scope: string): { kind: ScopeKind; name: string } {
  const m = /^(project|domain):(.*)$/.exec(scope.trim());
  return m ? { kind: m[1] as ScopeKind, name: m[2].trim() } : { kind: "global", name: "" };
}

export const joinScope = (kind: ScopeKind, name: string): string => (kind === "global" ? "global" : `${kind}:${name.trim()}`);

/** Distinct project names used in memory scopes, sorted. */
export const projectNames = (items: Memory[]): string[] =>
  [...new Set(items.map((m) => splitScope(m.scope)).filter((s) => s.kind === "project" && s.name).map((s) => s.name))].sort();

/** The headline for a memory card: its description, falling back to the name. */
export const memoryTitle = (m: Pick<Memory, "name" | "description">): string => m.description.trim() || m.name;

export const projectScope = (name: string): string => `project:${name.trim()}`;

/** Personal types stay on this machine unless the user says otherwise. */
export const defaultShare = (type: string): NewMemory["share"] => (type === "profile" || type === "growth" ? "local-only" : "any");

export function blankMemory(scope = "global", type = "preference"): NewMemory & { tagText: string } {
  return { name: "", type, description: "", body: "", scope, trigger: "", tags: [], surface: "digest", share: defaultShare(type), tagText: "" };
}

/** A problem with a new-memory form, or null when it can be saved. */
export function newMemoryProblem(m: Pick<NewMemory, "name" | "description" | "body" | "scope">): string | null {
  if (!/[a-z0-9]/i.test(m.name)) return "Give it a name (letters or digits).";
  if (!m.description.trim()) return "Add a one-line description.";
  if (m.description.trim().length > 300) return "The description is over 300 characters.";
  if (!m.body.trim()) return "Add the details.";
  if (m.body.trim().length > 8000) return "The details are over 8000 characters.";
  if (m.scope.startsWith("project:") && !m.scope.slice(8).trim()) return "Name the project (project:<name>).";
  return null;
}

const GROWTH_GROUPS: { tag: string; label: string }[] = [
  { tag: "strength", label: "Strengths" },
  { tag: "watch-out", label: "Watch-outs" },
  { tag: "growth", label: "Areas to grow" },
];

/** Growth entries grouped by what kind they are (the first tag); anything untagged counts as an area to grow. */
export function growthGroups(items: Memory[]): { label: string; items: Memory[] }[] {
  const kind = (m: Memory) => (GROWTH_GROUPS.some((g) => g.tag === m.tags[0]) ? m.tags[0] : "growth");
  return GROWTH_GROUPS.map((g) => ({ label: g.label, items: items.filter((m) => kind(m) === g.tag) })).filter((g) => g.items.length > 0);
}

/** Plain-language result of an analysis run. */
export function analysisMessage(r: AnalysisResult): string {
  const where = r.local ? "on this machine" : "with your configured cloud provider";
  const scope = `${r.sent} note${r.sent === 1 ? "" : "s"} analysed ${where}` + (r.withheld > 0 ? `; ${r.withheld} kept out by their sharing setting` : "");
  if (r.proposed === 0 && r.returned > 0) return `${scope}. The model suggested ${r.returned} pattern${r.returned === 1 ? "" : "s"}, but none was backed by two or more of your notes, so none was kept. A larger model usually does better; more lessons and corrections help too.`;
  if (r.proposed === 0) return `${scope}. No clear patterns yet: the model found nothing worth proposing. Save more lessons and corrections and try again.`;
  const failed = r.failed.length > 0 ? ` (${r.failed.length} could not be saved: ${r.failed.join("; ")})` : "";
  return `${scope}. ${r.proposed} proposal${r.proposed === 1 ? "" : "s"} waiting in your Inbox${failed}.`;
}

/** "Never" or a readable date for a unix-seconds timestamp. */
export const analysisDate = (secs: number): string => (secs > 0 ? new Date(secs * 1000).toLocaleDateString() : "never");

/** The problems found in a health check, in the order they should be shown. */
export function healthSections(h: MemoryHealth): { key: string; title: string; hint: string; items: Memory[] }[] {
  return [
    { key: "overlaps", title: "Possible duplicates", hint: "These look like the same thing written twice. Keep one and forget the other, or edit them so they say different things.", items: h.overlaps.flatMap(([a, b]) => [a, b]) },
    { key: "expired", title: "Expired", hint: "Past their expiry date, so agents no longer see them. Forget them or extend the date.", items: h.expired },
    { key: "stale", title: "Not confirmed in 90+ days", hint: "May no longer be true. Use Still true if it holds, edit it, or forget it.", items: h.stale },
    { key: "low", title: "Low confidence", hint: "Saved with low confidence. Confirm or remove.", items: h.low_confidence },
    { key: "unused", title: "Never pulled up by an agent (30+ days old)", hint: "Not necessarily wrong: agents may rely on the briefing. If it is no longer useful, forget it.", items: h.unused },
  ].filter((s) => s.items.length > 0);
}

/** Total number of things worth a look. */
export const healthIssueCount = (h: MemoryHealth): number =>
  h.overlaps.length +
  h.expired.length +
  h.stale.length +
  h.low_confidence.length +
  h.unused.length +
  (h.conflicts?.length ?? 0);

/** Distinct domain names (from `domain:<area>` scopes and memory tags) for Briefing Preview suggestions. */
export function domainSuggestions(items: Memory[]): string[] {
  const set = new Set<string>();
  const skipTags = new Set(["strength", "watch-out", "growth"]);
  for (const m of items) {
    const dom = splitScope(m.scope);
    if (dom.kind === "domain" && dom.name) {
      set.add(dom.name.toLowerCase());
    }
    for (const tag of m.tags) {
      const t = tag.trim().toLowerCase();
      if (t && !skipTags.has(t)) set.add(t);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** Saved memories linked to a workspace note (`linked` includes `note:<path>`). */
export function linkedMemoriesForNote(memories: Memory[], notePath: string): Memory[] {
  const target = `note:${notePath.replace(/\\/g, "/").toLowerCase()}`;
  return memories.filter((m) => m.linked.some((link) => link.replace(/\\/g, "/").toLowerCase() === target));
}
