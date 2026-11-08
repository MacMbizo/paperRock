import { parse, stringify } from "yaml";

export interface Parsed {
  data: Record<string, unknown>;
  body: string;
}

const FM = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/** Split a note into YAML frontmatter and markdown body. Unknown keys and order are preserved. */
export function splitFrontmatter(text: string): Parsed {
  const m = text.match(FM);
  if (!m) return { data: {}, body: text };
  try {
    const data = parse(m[1]);
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return { data: data as Record<string, unknown>, body: text.slice(m[0].length) };
    }
  } catch {
    /* malformed YAML: treat whole file as body so nothing is lost */
  }
  return { data: {}, body: text };
}

export function joinFrontmatter(data: Record<string, unknown>, body: string): string {
  if (Object.keys(data).length === 0) return body;
  return `---\n${stringify(data).trimEnd()}\n---\n${body}`;
}
