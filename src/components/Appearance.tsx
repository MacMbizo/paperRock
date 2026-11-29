import { useState } from "react";
import { ACCENTS, MODES, STYLES, applyTheme, loadTheme, saveTheme, type Theme } from "../lib/theme";
import { useStore } from "../store";

const dim = { color: "var(--fg-dim)" } as const;

/** Visual style, color mode, and optional accent override. Applies immediately and persists locally. */
export function Appearance() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const notesEnabled = useStore((s) => s.notesEnabled);
  const setNotesEnabled = useStore((s) => s.setNotesEnabled);
  const set = (t: Theme) => {
    setTheme(t);
    applyTheme(t);
    saveTheme(t);
  };
  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-semibold mb-1">Appearance</h3>
        <p className="text-xs" style={dim}>Pick a workspace visual style, color mode, or accent color.</p>
      </div>

      <div>
        <div className="text-xs font-medium mb-2" style={dim}>Visual style</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5" role="radiogroup" aria-label="Visual style">
          {STYLES.map((s) => {
            const active = theme.style === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={active}
                className="text-left p-3 rounded-lg border transition-colors"
                style={{
                  background: "var(--bg-surface)",
                  borderColor: active ? "var(--accent)" : "var(--border)",
                  boxShadow: active ? "0 0 0 1px var(--accent)" : "var(--shadow-card)",
                }}
                onClick={() => set({ ...theme, style: s.id })}
              >
                <div className="flex items-center gap-1.5 mb-2">
                  {s.swatches.map((hex) => (
                    <span
                      key={hex}
                      className="w-4 h-4 rounded-full border"
                      style={{ background: hex, borderColor: "var(--border)" }}
                      aria-hidden="true"
                    />
                  ))}
                  {active && (
                    <span className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                      Active
                    </span>
                  )}
                </div>
                <div className="font-semibold text-sm">{s.label}</div>
                <div className="text-xs mt-0.5 leading-snug" style={dim}>{s.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 pt-2 border-t" style={{ borderColor: "var(--border)" }}>
        <div className="flex items-center gap-2">
          <span className="text-xs w-24 shrink-0" style={dim}>Color mode</span>
          <div className="flex gap-1.5">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                className="px-2.5 py-1 rounded text-xs border capitalize"
                style={{
                  borderColor: theme.mode === m ? "var(--accent)" : "var(--border)",
                  background: theme.mode === m ? "var(--accent-soft)" : "var(--bg-surface)",
                  color: theme.mode === m ? "var(--accent)" : "var(--fg)",
                  fontWeight: theme.mode === m ? 600 : 400,
                }}
                onClick={() => set({ ...theme, mode: m })}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs w-24 shrink-0" style={dim}>Accent color</span>
          <div className="flex flex-wrap items-center gap-2">
            {ACCENTS.map((a) => {
              const active = theme.accent === a.id;
              return a.id === "auto" ? (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={active}
                  className="px-2 py-0.5 rounded text-xs border"
                  style={{
                    borderColor: active ? "var(--accent)" : "var(--border)",
                    background: active ? "var(--accent-soft)" : "var(--bg-surface)",
                    color: active ? "var(--accent)" : "var(--fg)",
                    fontWeight: active ? 600 : 400,
                  }}
                  onClick={() => set({ ...theme, accent: a.id })}
                >
                  {a.label}
                </button>
              ) : (
                <button
                  key={a.id}
                  type="button"
                  title={a.label}
                  aria-label={a.label}
                  aria-pressed={active}
                  className="w-5 h-5 rounded-full"
                  style={{
                    background: a.swatch,
                    boxShadow: active ? `0 0 0 2px var(--bg), 0 0 0 4px ${a.swatch}` : undefined,
                  }}
                  onClick={() => set({ ...theme, accent: a.id })}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div className="space-y-2 pt-3 border-t" style={{ borderColor: "var(--border)" }}>
        <div className="text-xs font-medium" style={dim}>Workspace mode</div>
        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={notesEnabled}
            onChange={(e) => setNotesEnabled(e.target.checked)}
          />
          <span>
            <span className="block font-medium text-sm">Show Notes workspace</span>
            <span className="block text-xs mt-0.5" style={dim}>
              Off by default — paperRock opens directly into your Memory &amp; Skills Hub. Turn on if you also want to browse a local folder of markdown notes.
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}
