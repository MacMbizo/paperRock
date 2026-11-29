import { joinFrontmatter } from "./frontmatter";
import type { Memory, NewMemory } from "./ipc";
import { growthGroups } from "./memory";

export type GrowthKind = "strength" | "watch-out" | "growth";
export type GrowthStatus = "active" | "focus" | "guardrailed" | "parked" | "graduated";
export type PromoteMode = "guardrail" | "coach" | "standard";
export type DraftKind = "skills" | "agents";
export type NudgeMode = "" | "apply" | "whisper" | "coach" | "guardrail" | "private";

export const NUDGE_OPTIONS: { value: NudgeMode; label: string; hint: string }[] = [
  { value: "", label: "Off", hint: "Does not fire automatically in live prompts or edits." },
  { value: "apply", label: "Silent apply (AI)", hint: "AI follows this standard quietly without mentioning it." },
  { value: "whisper", label: "Whisper suggestion (AI)", hint: "Offers at most one light suggestion per session when relevant." },
  { value: "coach", label: "Coach question (AI)", hint: "Pauses with one gentle question instead of taking over." },
  { value: "guardrail", label: "Guardrail check (AI)", hint: "Verifies or flags this before wrapping up or running matching edits." },
  { value: "private", label: "Private band only (never sent to AI)", hint: "Shown privately in your Claude Code prompt band; never enters AI context." },
];

const NUDGE_LABELS: Record<Exclude<NudgeMode, "">, string> = {
  apply: "Silent apply",
  whisper: "Whisper",
  coach: "Coach",
  guardrail: "Guardrail",
  private: "Private band",
};

export function parseGlobs(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)) {
    if (!out.includes(part) && out.length < 12) out.push(part);
  }
  return out;
}

export function defaultCueForGrowth(m: Pick<Memory, "name" | "description" | "body">, mode: NudgeMode): string {
  if (!mode) return "";
  const parsed = parseGrowthBody(m.body);
  const topic = m.name.trim() || "this area";
  if (mode === "apply") return clip(parsed.observed || m.description || topic, 240);
  if (mode === "coach") return clip(`Ask a brief check-in question about ${topic.toLowerCase()} before acting.`, 240);
  if (mode === "whisper") {
    if (parsed.watchFor && !parsed.practice) return clip(`Apply ${topic.toLowerCase()} standards; ${parsed.watchFor}`, 240);
    return clip(parsed.practice || parsed.observed || m.description || topic, 240);
  }
  return clip(parsed.practice || m.description || topic, 240);
}

export function nudgeBadge(m: Pick<Memory, "nudge" | "trigger" | "file_globs">): string | null {
  const mode = m.nudge?.trim() as NudgeMode;
  if (!mode || !(mode in NUDGE_LABELS)) return null;
  const label = NUDGE_LABELS[mode as Exclude<NudgeMode, "">];
  const hint = m.trigger.trim() || m.file_globs.join(", ");
  return hint ? `${label} · ${clip(hint, 40)}` : label;
}

export interface ParsedGrowthBody {
  observed: string;
  evidence: string[];
  trend: string;
  practice: string;
  watchFor: string;
  extra: string;
}

export interface EvidenceRef {
  label: string;
  memory: Memory | null;
}

export interface ArtifactRef {
  kind: "memory" | "note";
  target: string;
  label: string;
}

const VALID_STATUSES: Set<string> = new Set(["active", "focus", "guardrailed", "parked", "graduated"]);

const clip = (s: string, max: number): string => {
  const t = s.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};

export const todayIso = (now = new Date()): string => now.toISOString().slice(0, 10);

export function growthKind(m: Pick<Memory, "tags">): GrowthKind {
  const first = m.tags[0];
  if (first === "strength" || first === "watch-out" || first === "growth") return first;
  return "growth";
}

export function growthStatus(m: Pick<Memory, "status">): GrowthStatus {
  const s = m.status?.trim();
  if (!s) return "active";
  return VALID_STATUSES.has(s) ? (s as GrowthStatus) : "active";
}

export function isFocusDue(m: Pick<Memory, "status" | "review_on">, today = todayIso()): boolean {
  return growthStatus(m) === "focus" && Boolean(m.review_on) && m.review_on <= today;
}

const SECTION_LABELS: { prefix: RegExp; key: keyof Omit<ParsedGrowthBody, "evidence" | "extra"> | "evidence" }[] = [
  { prefix: /^\*\*Observed:\*\*\s*(.*)$/i, key: "observed" },
  { prefix: /^\*\*Evidence:\*\*\s*(.*)$/i, key: "evidence" },
  { prefix: /^\*\*Trend:\*\*\s*(.*)$/i, key: "trend" },
  { prefix: /^\*\*Try:\*\*\s*(.*)$/i, key: "practice" },
  { prefix: /^\*\*Watch for overdoing it:\*\*\s*(.*)$/i, key: "watchFor" },
];

/** Parse the structured sections generated on a growth memory body, tolerating manual user edits. */
export function parseGrowthBody(body: string): ParsedGrowthBody {
  const buckets: Record<"observed" | "evidence" | "trend" | "practice" | "watchFor" | "extra", string[]> = {
    observed: [],
    evidence: [],
    trend: [],
    practice: [],
    watchFor: [],
    extra: [],
  };
  let cur: keyof typeof buckets = "extra";

  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    const hit = SECTION_LABELS.find((s) => s.prefix.test(trimmed));
    if (hit) {
      cur = hit.key;
      const rest = trimmed.replace(hit.prefix, "$1").trim();
      if (rest) buckets[cur].push(rest);
      continue;
    }
    if (!trimmed) {
      cur = "extra";
      if (buckets.extra.length > 0 && buckets.extra[buckets.extra.length - 1] !== "") buckets.extra.push("");
      continue;
    }
    buckets[cur].push(trimmed);
  }

  const joinClean = (parts: string[]) => parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const evidenceRaw = buckets.evidence.filter(Boolean).join("; ");
  const evidence = evidenceRaw
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    observed: joinClean(buckets.observed),
    evidence,
    trend: joinClean(buckets.trend),
    practice: joinClean(buckets.practice),
    watchFor: joinClean(buckets.watchFor),
    extra: joinClean(buckets.extra),
  };
}

export function resolveEvidence(names: string[], saved: Memory[]): EvidenceRef[] {
  return names.map((label) => {
    const norm = label.trim().toLowerCase();
    const memory =
      saved.find((m) => m.name.trim().toLowerCase() === norm || m.slug.toLowerCase() === norm) ?? null;
    return { label, memory };
  });
}

export function partitionGrowthEntries(entries: Memory[], today = todayIso()): {
  focus: Memory[];
  activeGroups: { label: string; items: Memory[] }[];
  parked: Memory[];
  graduated: Memory[];
} {
  const focus = entries
    .filter((m) => growthStatus(m) === "focus")
    .sort((a, b) => {
      const da = isFocusDue(a, today) ? 0 : 1;
      const db = isFocusDue(b, today) ? 0 : 1;
      return da - db || a.review_on.localeCompare(b.review_on) || a.name.localeCompare(b.name);
    });
  const activePool = entries.filter((m) => {
    const st = growthStatus(m);
    return st === "active" || st === "guardrailed";
  });
  const parked = entries.filter((m) => growthStatus(m) === "parked").sort((a, b) => a.name.localeCompare(b.name));
  const graduated = entries
    .filter((m) => growthStatus(m) === "graduated")
    .sort((a, b) => b.last_confirmed.localeCompare(a.last_confirmed) || a.name.localeCompare(b.name));

  return { focus, activeGroups: growthGroups(activePool), parked, graduated };
}

export function parseArtifactLink(link: string): ArtifactRef {
  if (link.startsWith("memory:")) {
    const target = link.slice("memory:".length).trim();
    return { kind: "memory", target, label: target };
  }
  if (link.startsWith("note:")) {
    const target = link.slice("note:".length).trim();
    return { kind: "note", target, label: target.split("/").pop() ?? target };
  }
  return { kind: "memory", target: link.trim(), label: link.trim() };
}

/** Build a neutral, shareable operational memory draft from a private growth entry (never copies diagnosis prose). */
export function draftMemoryFromGrowth(m: Memory, mode: PromoteMode): NewMemory & { tagText: string } {
  const parsed = parseGrowthBody(m.body);
  const topic = m.name.trim() || "Growth rule";
  const action = parsed.practice || m.description.trim() || `Apply ${topic}`;

  if (mode === "guardrail") {
    const tags = ["guardrail", "from-growth"];
    return {
      name: `${clip(topic, 69)} guardrail`,
      type: "lesson",
      description: clip(action, 300),
      body: parsed.practice
        ? `${parsed.practice}\n\nKeep this guardrail active so this check is handled automatically before wrapping up.`
        : `Apply this check automatically during work related to ${topic.toLowerCase()}.`,
      scope: "global",
      trigger: clip(`when working on ${topic.toLowerCase()}`, 120),
      tags,
      tagText: tags.join(", "),
      surface: "digest",
      share: "any",
    };
  }

  if (mode === "coach") {
    const tags = ["coach", "from-growth"];
    const desc = clip(`Ask the user to verify ${topic.toLowerCase()} before fixing silently`, 300);
    return {
      name: `${clip(topic, 73)} coach`,
      type: "feedback",
      description: desc,
      body: parsed.practice
        ? `Do not silently take over or work around this. When ${topic.toLowerCase()} comes up, pause and nudge the user:\n\n${parsed.practice}`
        : `When ${topic.toLowerCase()} comes up, pause and ask the user for their check or hypothesis rather than acting silently.`,
      scope: "global",
      trigger: "",
      tags,
      tagText: tags.join(", "),
      surface: "digest",
      share: "any",
    };
  }

  const tags = ["standard", "from-growth"];
  const standardLine = parsed.observed || m.description.trim() || `Maintain high standards for ${topic.toLowerCase()}.`;
  const balanceLine = parsed.watchFor ? `\n\nKeep it proportional: ${parsed.watchFor}` : "";
  return {
    name: `${clip(topic, 70)} standard`,
    type: "preference",
    description: clip(m.description.trim() || standardLine, 300),
    body: `${standardLine}${balanceLine}`,
    scope: "global",
    trigger: "",
    tags,
    tagText: tags.join(", "),
    surface: "digest",
    share: "any",
  };
}

/** Slug matching `^[a-z0-9-]+$` (max 64 chars) for Skills and Agents collections. */
export function skillSlug(name: string): string {
  const s = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return s || "growth-skill";
}

/** Draft a workspace SKILL.md or Claude Code agent file from a growth entry (neutral operational content only). */
export function draftWorkspaceArtifact(
  m: Memory,
  kind: DraftKind,
): { name: string; description: string; body: string; frontmatter: Record<string, unknown>; markdown: string } {
  const parsed = parseGrowthBody(m.body);
  const name = skillSlug(m.name);
  const topic = m.name.trim() || name;
  const action = parsed.practice || parsed.observed || m.description.trim() || topic;
  const description = clip(
    kind === "skills"
      ? `Checklist and instructions for ${topic.toLowerCase()}: ${action}`
      : `Focused reviewer for ${topic.toLowerCase()}: ${action}`,
    300,
  );

  if (kind === "skills") {
    const frontmatter = { name, description, tags: ["from-growth"] };
    const lines = [
      `# ${topic}`,
      "",
      "## When to use",
      "",
      `Use this skill when working on tasks involving ${topic.toLowerCase()}.`,
      "",
      "## Instructions",
      "",
      `- ${action}`,
    ];
    if (parsed.observed && parsed.observed !== action) lines.push(`- Standard to keep: ${parsed.observed}`);
    lines.push("", "## Checklist", "", `- [ ] Verify ${topic.toLowerCase()} before wrapping up`);
    if (parsed.watchFor) lines.push("", "## Balance", "", `- ${parsed.watchFor}`);
    const body = `${lines.join("\n")}\n`;
    return { name, description, body, frontmatter, markdown: joinFrontmatter(frontmatter, body) };
  }

  const frontmatter = { name, description, tools: ["Read", "Grep", "Glob"], model: "inherit" };
  const lines = [
    `You are a focused reviewer for ${topic.toLowerCase()}.`,
    "",
    "## Responsibilities",
    "",
    `- ${action}`,
  ];
  if (parsed.observed && parsed.observed !== action) lines.push(`- Maintain the bar: ${parsed.observed}`);
  lines.push(
    "",
    "## Guidelines",
    "",
    "- Inspect the workspace files directly and cite concrete file paths and line numbers.",
    "- Keep feedback calm, specific, and minimal.",
  );
  if (parsed.watchFor) lines.push("", "## What to watch out for", "", `- ${parsed.watchFor}`);
  const body = `${lines.join("\n")}\n`;
  return { name, description, body, frontmatter, markdown: joinFrontmatter(frontmatter, body) };
}

/** Generate a clean, private Markdown reflection report of all growth entries and cited evidence. */
export function buildGrowthReport(entries: Memory[], saved: Memory[], today = todayIso()): string {
  const { focus, activeGroups, parked, graduated } = partitionGrowthEntries(entries, today);
  const activeCount = activeGroups.reduce((n, g) => n + g.items.length, 0);
  const lines: string[] = [
    "# Private Growth & Reflection Report",
    "",
    `_Generated ${today} · ${entries.length} total (${focus.length} active focus, ${activeCount} open, ${graduated.length} graduated, ${parked.length} parked)_`,
    "",
  ];

  const renderItem = (m: Memory) => {
    const parsed = parseGrowthBody(m.body);
    const status = growthStatus(m);
    const meta = [growthKind(m), status !== "active" ? status : "", parsed.trend ? `trend: ${parsed.trend}` : ""].filter(Boolean).join(" · ");
    lines.push(`### ${m.name}`);
    if (meta) lines.push(`_${meta}_`);
    lines.push("");
    lines.push(parsed.observed || m.description || m.body);
    if (parsed.practice) lines.push("", `**Try:** ${parsed.practice}`);
    if (parsed.watchFor) lines.push("", `**Watch for overdoing it:** ${parsed.watchFor}`);
    if (status === "focus" && m.review_on) lines.push("", `**Next check-in:** ${m.review_on}`);
    if (status === "graduated" && m.last_confirmed) lines.push("", `**Graduated:** ${m.last_confirmed}`);
    if (parsed.evidence.length > 0) {
      const refs = resolveEvidence(parsed.evidence, saved).map((r) =>
        r.memory?.created ? `${r.label} (${r.memory.created})` : r.label,
      );
      lines.push("", `**Evidence:** ${refs.join("; ")}`);
    }
    if (m.linked.length > 0) {
      lines.push("", `**Linked:** ${m.linked.map((l) => parseArtifactLink(l).target).join(", ")}`);
    }
    lines.push("");
  };

  if (focus.length > 0) {
    lines.push("## Active focus", "");
    focus.forEach(renderItem);
  }
  for (const g of activeGroups) {
    lines.push(`## ${g.label}`, "");
    g.items.forEach(renderItem);
  }
  if (graduated.length > 0) {
    lines.push("## Graduated wins", "");
    graduated.forEach(renderItem);
  }
  if (parked.length > 0) {
    lines.push("## Parked", "");
    parked.forEach(renderItem);
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
