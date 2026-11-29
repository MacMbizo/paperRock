export interface HeadingItem {
  level: 1 | 2 | 3;
  text: string;
  /** 0-based index among rendered H1-H3 headings in the editor DOM */
  index: number;
}

const stripInline = (raw: string): string =>
  raw
    .replace(/\s+#+\s*$/, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();

/** Extract ATX headings (H1-H3) outside fenced code blocks, preserving DOM heading order. */
export function extractOutline(markdown: string): HeadingItem[] {
  const out: HeadingItem[] = [];
  let inFence = false;
  let idx = 0;
  for (const line of markdown.split(/\r?\n/)) {
    const t = line.trimStart();
    if (t.startsWith("```") || t.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{1,3})\s+(.+?)\s*$/.exec(t);
    if (!m) continue;
    const text = stripInline(m[2]);
    if (!text) continue;
    out.push({ level: m[1].length as 1 | 2 | 3, text, index: idx++ });
  }
  return out;
}

/** Approximate word count and reading time (220 wpm), ignoring fence markers and markdown punctuation. */
export function wordStats(markdown: string): { words: number; minutes: number } {
  const cleaned = markdown
    .split(/\r?\n/)
    .filter((l) => {
      const t = l.trimStart();
      return !t.startsWith("```") && !t.startsWith("~~~");
    })
    .join(" ")
    .replace(/[#>*`[\]()\-_|~]+/g, " ")
    .trim();
  if (!cleaned) return { words: 0, minutes: 0 };
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  return { words, minutes: words === 0 ? 0 : Math.max(1, Math.round(words / 220)) };
}
