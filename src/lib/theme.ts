export type Mode = "system" | "light" | "dark";
export type Accent = "blue" | "violet" | "green" | "orange" | "rose";

export interface Theme {
  mode: Mode;
  accent: Accent;
}

export const MODES: Mode[] = ["system", "light", "dark"];
export const ACCENTS: { id: Accent; label: string; swatch: string }[] = [
  { id: "blue", label: "Blue", swatch: "#2383e2" },
  { id: "violet", label: "Violet", swatch: "#7c5cdb" },
  { id: "green", label: "Green", swatch: "#2a9d6f" },
  { id: "orange", label: "Orange", swatch: "#d9730d" },
  { id: "rose", label: "Rose", swatch: "#d6336c" },
];

const KEY = "paperrock.theme";
export const DEFAULT_THEME: Theme = { mode: "system", accent: "blue" };

/** Validate untrusted stored data; anything unexpected falls back to the defaults. */
export function parseTheme(raw: unknown): Theme {
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    mode: MODES.includes(o.mode as Mode) ? (o.mode as Mode) : DEFAULT_THEME.mode,
    accent: ACCENTS.some((a) => a.id === o.accent) ? (o.accent as Accent) : DEFAULT_THEME.accent,
  };
}

/** Storage can be unavailable (private mode, blocked data), so every access is guarded. */
export function loadTheme(): Theme {
  try {
    return parseTheme(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveTheme(t: Theme): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* not persisted; still applied for this session */
  }
}

/** "system" removes the override so the OS preference decides; blue is the CSS default. */
export function applyTheme(t: Theme, root: HTMLElement = document.documentElement): void {
  if (t.mode === "system") delete root.dataset.theme;
  else root.dataset.theme = t.mode;
  if (t.accent === "blue") delete root.dataset.accent;
  else root.dataset.accent = t.accent;
}

export const nextMode = (m: Mode): Mode => MODES[(MODES.indexOf(m) + 1) % MODES.length];
