import { useState } from "react";
import { setupBadge } from "../lib/memorySetup";
import { useMemorySetup } from "../lib/useMemorySetup";
import { useStore } from "../store";
import { Appearance } from "./Appearance";
import { AiSettings } from "./AiSettings";
import { McpInfo } from "./McpInfo";
import { MemorySettings } from "./MemorySettings";
import { IconButton } from "./icons";
import { useDialog } from "../lib/useDialog";

const SECTIONS = [
  { id: "appearance", label: "Appearance", hint: "Theme and accent" },
  { id: "ai", label: "AI provider", hint: "Summaries and tags" },
  { id: "search", label: "Search", hint: "Find notes by meaning" },
  { id: "memory", label: "Agent memory", hint: "Shared memory for Claude" },
  { id: "connect", label: "Connect notes", hint: "Let agents read your notes" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

const KEY = "paperrock.settings.section";
const isSection = (v: string | null | undefined): v is SectionId => SECTIONS.some((s) => s.id === v);

function remembered(): SectionId | null {
  try {
    const v = localStorage.getItem(KEY);
    return isSection(v) ? v : null;
  } catch {
    return null; // storage can be blocked; the dialog just opens on the default
  }
}

/** Settings as a few focused sections instead of one long scroll. Opens where you were, or where you asked to go. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const requested = useStore((s) => s.settingsSection);
  const setup = useMemorySetup();
  // where to open: a requested section, else the last one used, else (first visit) wherever setup is unfinished
  const [chosen, setChosen] = useState<SectionId | null>(() => (isSection(requested) ? requested : remembered()));
  const needsSetup = !!setup.info && setup.steps.some((s) => s.state === "todo" || s.state === "attention");
  const section: SectionId = chosen ?? (needsSetup ? "memory" : "appearance");
  const setSection = (id: SectionId) => {
    setChosen(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // not remembered; harmless
    }
  };

  const dialog = useDialog<HTMLDivElement>(onClose);

  const memoryBadge = setup.info ? setupBadge(setup.steps) : "ok";
  const aiView = section === "search" ? "search" : "ai";

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "rgba(0,0,0,0.4)" }} onMouseDown={onClose}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        tabIndex={-1}
        className="outline-none w-[52rem] max-w-[95vw] h-[36rem] max-h-[90vh] flex rounded-lg border overflow-hidden shadow-2xl"
        style={{ background: "var(--bg)", borderColor: "var(--border)" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <nav className="w-36 sm:w-48 shrink-0 border-r p-2 overflow-y-auto" style={{ background: "var(--bg-side)", borderColor: "var(--border)" }} aria-label="Settings sections">
          <h2 className="px-2 py-2 font-semibold">Settings</h2>
          {SECTIONS.map((s) => {
            const active = section === s.id;
            return (
              <button
                key={s.id}
                aria-current={active ? "page" : undefined}
                className="w-full text-left px-2 py-1.5 rounded mb-0.5 flex items-center gap-2"
                style={{ background: active ? "var(--bg-hover)" : undefined, fontWeight: active ? 600 : 400 }}
                onClick={() => setSection(s.id)}
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-sm truncate">{s.label}</span>
                  <span className="block text-xs truncate font-normal" style={{ color: "var(--fg-dim)" }}>{s.hint}</span>
                </span>
                {s.id === "memory" && memoryBadge !== "ok" && (
                  <span
                    title={memoryBadge === "attention" ? "Needs attention" : "Setup not finished"}
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: memoryBadge === "attention" ? "var(--warn)" : "var(--accent)" }}
                  >
                    <span className="sr-only">{memoryBadge === "attention" ? "Needs attention" : "Setup not finished"}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 relative">
          <IconButton icon="x" label="Close settings" className="absolute top-2 right-3" onClick={onClose} />
          {section === "appearance" && <Appearance />}
          {/* kept mounted so unsaved AI/search edits survive switching between those two */}
          <div hidden={section !== "ai" && section !== "search"}>
            <AiSettings view={aiView} />
          </div>
          {section === "memory" && <MemorySettings setup={setup} onClose={onClose} />}
          {section === "connect" && <McpInfo />}
        </div>
      </div>
    </div>
  );
}
