export type ThemeStyle = "obsidian" | "editorial" | "swiss" | "graphite" | "neural" | "phosphor";
export type Mode = "system" | "light" | "dark";
export type Accent = "auto" | "blue" | "violet" | "green" | "orange" | "rose";

export interface Theme {
  style: ThemeStyle;
  mode: Mode;
  accent: Accent;
}

export const STYLES: { id: ThemeStyle; label: string; hint: string; swatches: [string, string, string] }[] = [
  {
    id: "obsidian",
    label: "Obsidian Pro",
    hint: "Matte charcoal layers, crisp 1px hairlines, electric indigo CTA & mint highlights",
    swatches: ["#111114", "#1a1a21", "#5b5bf7"],
  },
  {
    id: "editorial",
    label: "Warm Editorial",
    hint: "Warm paper tones, tactile reading rhythm, slate-indigo accent",
    swatches: ["#fcfbf8", "#f4f1ea", "#4f46e5"],
  },
  {
    id: "swiss",
    label: "Swiss Precision",
    hint: "Crisp geometric grid, deep teal focus, sharper corners",
    swatches: ["#ffffff", "#f4f7f6", "#0d9488"],
  },
  {
    id: "graphite",
    label: "Executive Graphite",
    hint: "Layered slate depth, crisp highlights, cobalt accent",
    swatches: ["#121316", "#1d2026", "#60a5fa"],
  },
  {
    id: "neural",
    label: "Neural IDE",
    hint: "Midnight slate, electric cyan, monospace paths & clean sans prose",
    swatches: ["#0d1117", "#161e29", "#38bdf8"],
  },
  {
    id: "phosphor",
    label: "Phosphor Lab",
    hint: "Dot-matrix canvas, phosphor green & amber, retro-lab mono chrome",
    swatches: ["#0b0f0d", "#151e19", "#4ade80"],
  },
];

export const MODES: Mode[] = ["system", "light", "dark"];
export const ACCENTS: { id: Accent; label: string; swatch: string }[] = [
  { id: "auto", label: "Style default", swatch: "linear-gradient(135deg, #4f46e5, #0d9488)" },
  { id: "blue", label: "Blue", swatch: "#2383e2" },
  { id: "violet", label: "Violet", swatch: "#7c5cdb" },
  { id: "green", label: "Green", swatch: "#2a9d6f" },
  { id: "orange", label: "Orange", swatch: "#d9730d" },
  { id: "rose", label: "Rose", swatch: "#d6336c" },
];

const KEY = "paperrock.theme";
export const DEFAULT_THEME: Theme = { style: "obsidian", mode: "dark", accent: "auto" };

/** Validate untrusted stored data; anything unexpected falls back to defaults while preserving legacy settings. */
export function parseTheme(raw: unknown): Theme {
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    style: STYLES.some((s) => s.id === o.style) ? (o.style as ThemeStyle) : DEFAULT_THEME.style,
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

/** Apply visual style, color mode, and optional accent override on the root element. */
export function applyTheme(t: Theme, root: HTMLElement = document.documentElement): void {
  if (t.style === "editorial") delete root.dataset.style;
  else root.dataset.style = t.style;
  if (t.mode === "system") delete root.dataset.theme;
  else root.dataset.theme = t.mode;
  if (t.accent === "auto") delete root.dataset.accent;
  else root.dataset.accent = t.accent;
}

export const nextMode = (m: Mode): Mode => MODES[(MODES.indexOf(m) + 1) % MODES.length];
export const nextStyle = (s: ThemeStyle): ThemeStyle => STYLES[(STYLES.findIndex((x) => x.id === s) + 1) % STYLES.length].id;
