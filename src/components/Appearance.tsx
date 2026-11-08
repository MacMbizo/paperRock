import { useState } from "react";
import { ACCENTS, MODES, applyTheme, loadTheme, saveTheme, type Theme } from "../lib/theme";

const dim = { color: "var(--fg-dim)" } as const;

/** Light/dark/system and accent colour. Applies immediately and is remembered on this computer. */
export function Appearance() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const set = (t: Theme) => {
    setTheme(t);
    applyTheme(t);
    saveTheme(t);
  };
  return (
    <div className="mb-4 pb-3 border-b" style={{ borderColor: "var(--border)" }}>
      <h3 className="font-semibold mb-2 text-sm">Appearance</h3>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-xs w-14" style={dim}>Theme</span>
        {MODES.map((m) => (
          <button
            key={m}
            className="px-2 py-0.5 rounded text-sm border"
            style={{ borderColor: "var(--border)", background: theme.mode === m ? "var(--bg-hover)" : undefined, fontWeight: theme.mode === m ? 600 : 400 }}
            onClick={() => set({ ...theme, mode: m })}
          >
            {m}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs w-14" style={dim}>Accent</span>
        {ACCENTS.map((a) => (
          <button
            key={a.id}
            title={a.label}
            aria-label={a.label}
            aria-pressed={theme.accent === a.id}
            className="w-6 h-6 rounded-full"
            style={{ background: a.swatch, boxShadow: theme.accent === a.id ? `0 0 0 2px var(--bg), 0 0 0 4px ${a.swatch}` : undefined }}
            onClick={() => set({ ...theme, accent: a.id })}
          />
        ))}
      </div>
    </div>
  );
}
