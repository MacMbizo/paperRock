import { stringify } from "yaml";
import { display } from "./schema";

export type Kind = "agents" | "skills";

export interface SyncNote {
  path: string;
  data: Record<string, unknown>;
  body: string;
}

export interface Built {
  name: string;
  content: string;
  /** reasons this note cannot be exported yet */
  problems: string[];
}

export type Status = "new" | "unchanged" | "update" | "modified-outside" | "invalid";

export interface Existing {
  content: string;
  /** true when the file is exactly what paperRock last wrote */
  managed: boolean;
}

export interface PlanItem {
  note: SyncNote;
  built: Built;
  status: Status;
  /** whether it is ticked by default */
  selected: boolean;
}

const NAME = /^[a-z0-9-]+$/;

/** Build the Claude Code file for one note: `agents/<name>.md` or `skills/<name>/SKILL.md`. */
export function buildExport(kind: Kind, note: SyncNote): Built {
  const name = display(note.data.name).trim();
  const description = display(note.data.description).trim();
  const problems: string[] = [];
  if (!name) problems.push("missing name");
  else if (!NAME.test(name) || name.length > 64) problems.push("name must be lowercase letters, digits and hyphens (max 64)");
  if (!description) problems.push("missing description");
  if (kind === "skills" && description.length > 1024) problems.push("description is longer than 1024 characters");

  const fm: Record<string, string> = { name, description };
  if (kind === "agents") {
    const tools = Array.isArray(note.data.tools) ? note.data.tools.map(String).filter(Boolean) : display(note.data.tools).split(",").map((t) => t.trim()).filter(Boolean);
    if (tools.length) fm.tools = tools.join(", ");
    const model = display(note.data.model).trim();
    if (model && model !== "inherit") fm.model = model;
  }
  // lineWidth 0: never fold long descriptions across lines
  const content = `---\n${stringify(fm, { lineWidth: 0 }).trimEnd()}\n---\n\n${note.body.trim()}\n`;
  return { name, content, problems };
}

/**
 * Decide what a sync would do for each note. `existing` is keyed by the exported name (null = file absent).
 * Files that someone edited outside paperRock are never ticked by default, so they are not overwritten by accident.
 */
export function planSync(kind: Kind, notes: SyncNote[], existing: Record<string, Existing | null>): PlanItem[] {
  const built = notes.map((note) => ({ note, built: buildExport(kind, note) }));
  const counts = new Map<string, number>();
  for (const b of built) if (b.built.name) counts.set(b.built.name, (counts.get(b.built.name) ?? 0) + 1);

  return built.map(({ note, built: b }) => {
    if ((counts.get(b.name) ?? 0) > 1) b.problems.push(`another note also exports the name "${b.name}"`);
    if (b.problems.length) return { note, built: b, status: "invalid" as const, selected: false };
    const ex = existing[b.name] ?? null;
    if (!ex) return { note, built: b, status: "new" as const, selected: true };
    if (ex.content === b.content) return { note, built: b, status: "unchanged" as const, selected: false };
    return ex.managed ? { note, built: b, status: "update" as const, selected: true } : { note, built: b, status: "modified-outside" as const, selected: false };
  });
}

export const STATUS_LABEL: Record<Status, string> = {
  new: "new",
  unchanged: "up to date",
  update: "will update",
  "modified-outside": "differs — edited outside paperRock",
  invalid: "cannot export",
};
