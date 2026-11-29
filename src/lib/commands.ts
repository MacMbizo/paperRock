export type PaletteMode = "text" | "meaning" | "memory" | "commands";

export interface PaletteAction {
  id: string;
  label: string;
  section: string;
  shortcut?: string;
  keywords?: string;
  run: () => void | Promise<void>;
}

/**
 * Leading shorthand prefixes override the active palette tab cleanly:
 * `>` commands, `@` agent memories, `?` meaning search.
 */
export function parsePaletteInput(raw: string, explicitMode: PaletteMode): { mode: PaletteMode; query: string } {
  const trimmedLeft = raw.trimStart();
  if (trimmedLeft.startsWith(">")) return { mode: "commands", query: trimmedLeft.slice(1).trimStart() };
  if (trimmedLeft.startsWith("@")) return { mode: "memory", query: trimmedLeft.slice(1).trimStart() };
  if (trimmedLeft.startsWith("?")) return { mode: "meaning", query: trimmedLeft.slice(1).trimStart() };
  return { mode: explicitMode, query: raw };
}

/** Case-insensitive multi-word match against action label, section, and keywords. */
export function filterCommands(actions: PaletteAction[], query: string): PaletteAction[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return actions;
  return actions.filter((a) => {
    const hay = `${a.section} ${a.label} ${a.keywords ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
