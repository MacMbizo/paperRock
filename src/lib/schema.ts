import { parse, stringify } from "yaml";

export type FieldType = "text" | "select" | "date" | "number" | "tags" | "checkbox";

export interface Field {
  key: string;
  type: FieldType;
  options?: string[];
  required?: boolean;
  default?: unknown;
  /** regex the value must match (text fields) */
  pattern?: string;
  maxLength?: number;
}

export interface Schema {
  name: string;
  fields: Field[];
  view?: "table" | "board";
  /** key of a `select` field used for board columns */
  groupBy?: string;
  /** markdown body given to new notes in this collection */
  template?: string;
  /** when set, the collection can be synced to Claude Code as agents or skills */
  exportKind?: "agents" | "skills";
}

const TYPES: FieldType[] = ["text", "select", "date", "number", "tags", "checkbox"];

/** Parse `_schema.yaml`. Returns null when it is missing/invalid so the UI can fall back gracefully. */
export function parseSchema(text: string): Schema | null {
  try {
    const raw = parse(text);
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.fields)) return null;
    const fields: Field[] = raw.fields
      .filter((f: unknown) => f && typeof f === "object" && typeof (f as Field).key === "string")
      .map((f: Field) => ({
        key: f.key,
        type: TYPES.includes(f.type) ? f.type : "text",
        options: Array.isArray(f.options) ? f.options.map(String) : undefined,
        required: f.required === true,
        default: f.default,
        pattern: typeof f.pattern === "string" ? f.pattern : undefined,
        maxLength: typeof f.maxLength === "number" ? f.maxLength : undefined,
      }));
    return {
      name: typeof raw.name === "string" ? raw.name : "Collection",
      fields,
      view: raw.view === "board" ? "board" : "table",
      groupBy: typeof raw.groupBy === "string" ? raw.groupBy : undefined,
      template: typeof raw.template === "string" ? raw.template : undefined,
      exportKind: raw.exportKind === "agents" || raw.exportKind === "skills" ? raw.exportKind : undefined,
    };
  } catch {
    return null;
  }
}

export const stringifySchema = (s: Schema): string => stringify(s);

/** Names of required fields that are empty in `data`. */
export function missingRequired(schema: Schema, data: Record<string, unknown>): string[] {
  return schema.fields
    .filter((f) => f.required)
    .filter((f) => {
      const v = data[f.key];
      return v == null || v === "" || (Array.isArray(v) && v.length === 0);
    })
    .map((f) => f.key);
}

/** Problems per field key: missing required values, pattern and length violations. */
export function problems(schema: Schema, data: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of schema.fields) {
    const v = data[f.key];
    const empty = v == null || v === "" || (Array.isArray(v) && v.length === 0);
    if (empty) {
      if (f.required) out[f.key] = "Required";
      continue;
    }
    const str = display(v);
    if (f.pattern) {
      try {
        if (!new RegExp(f.pattern).test(str)) out[f.key] = `Must match ${f.pattern}`;
      } catch {
        /* bad regex in schema: ignore rule */
      }
    }
    if (f.maxLength && str.length > f.maxLength) out[f.key] = `Max ${f.maxLength} characters`;
  }
  return out;
}

/** Frontmatter for a new note in the collection, from field defaults. */
export function defaultsFor(schema: Schema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of schema.fields) {
    if (f.default !== undefined) out[f.key] = f.default;
    else if (f.type === "tags") out[f.key] = [];
    else if (f.type === "checkbox") out[f.key] = false;
    else if (f.type === "select" && f.options?.length) out[f.key] = f.options[0];
    else out[f.key] = "";
  }
  return out;
}

/** Convert a raw input string to the stored value for a field type. */
export function coerce(f: Field, raw: string): unknown {
  if (f.type === "number") return raw.trim() === "" ? "" : Number.isNaN(Number(raw)) ? raw : Number(raw);
  if (f.type === "tags") return raw.split(",").map((s) => s.trim()).filter(Boolean);
  return raw;
}

export const display = (v: unknown): string =>
  v == null ? "" : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v);

export interface Template {
  key: string;
  label: string;
  schema: Schema;
}

const status = ["todo", "doing", "done"];

export const TEMPLATES: Template[] = [
  {
    key: "tasks",
    label: "Project tasks (board)",
    schema: {
      template: "## Goal\n\n## Notes\n\n## Checklist\n\n- [ ] \n",
      name: "Tasks",
      view: "board",
      groupBy: "status",
      fields: [
        { key: "status", type: "select", options: status, required: true },
        { key: "owner", type: "text" },
        { key: "due", type: "date" },
        { key: "tags", type: "tags" },
      ],
    },
  },
  {
    key: "agents",
    label: "Agents",
    schema: {
      template: "You are a ...\n\n## Responsibilities\n\n## Guidelines\n",
      name: "Agents",
      exportKind: "agents",
      view: "table",
      fields: [
        { key: "name", type: "text", required: true, pattern: "^[a-z0-9-]+$", maxLength: 64 },
        { key: "description", type: "text", required: true },
        { key: "tools", type: "tags" },
        { key: "model", type: "select", options: ["inherit", "opus", "sonnet", "haiku"], default: "inherit" },
      ],
    },
  },
  {
    key: "skills",
    label: "Skills (SKILL.md fields)",
    schema: {
      template: "# Skill title\n\n## When to use\n\n## Instructions\n",
      name: "Skills",
      exportKind: "skills",
      view: "table",
      fields: [
        { key: "name", type: "text", required: true, pattern: "^[a-z0-9-]+$", maxLength: 64 },
        { key: "description", type: "text", required: true, maxLength: 1024 },
        { key: "tags", type: "tags" },
      ],
    },
  },
  {
    key: "prompts",
    label: "Prompts",
    schema: {
      template: "## Prompt\n\n## Notes\n",
      name: "Prompts",
      view: "table",
      fields: [
        { key: "category", type: "text" },
        { key: "model", type: "text" },
        { key: "tags", type: "tags" },
      ],
    },
  },
  {
    key: "adr",
    label: "Decisions (ADR)",
    schema: {
      template: "## Context\n\n## Decision\n\n## Consequences\n",
      name: "Decisions",
      view: "board",
      groupBy: "status",
      fields: [
        { key: "status", type: "select", options: ["proposed", "accepted", "superseded", "rejected"], required: true },
        { key: "date", type: "date" },
        { key: "tags", type: "tags" },
      ],
    },
  },
  {
    key: "meetings",
    label: "Meeting notes",
    schema: {
      template: "## Agenda\n\n## Notes\n\n## Action items\n\n- [ ] \n",
      name: "Meetings",
      view: "table",
      fields: [
        { key: "date", type: "date", required: true },
        { key: "attendees", type: "tags" },
        { key: "tags", type: "tags" },
      ],
    },
  },
];
