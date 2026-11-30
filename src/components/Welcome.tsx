import { useEffect, useState } from "react";
import { setupProgress } from "../lib/memorySetup";
import { useDialog } from "../lib/useDialog";
import { useMemorySetup } from "../lib/useMemorySetup";
import { markWelcomeSeen, welcomeDecision, welcomeSeen } from "../lib/welcome";
import { useStore } from "../store";
import { Icon, IconButton, type IconName } from "./icons";
import { MemorySettings } from "./MemorySettings";

const dim = { color: "var(--fg-dim)" };
const border = { borderColor: "var(--border)" };
const STEPS = ["Welcome", "Connect your assistant", "Notes", "Ready"] as const;

const PARTS: { icon: IconName; title: string; text: string }[] = [
  { icon: "memory", title: "Agent memory", text: "One private memory that Claude Code and your other assistants share: your preferences, corrections, lessons and project context. Plain markdown in its own git folder." },
  { icon: "check", title: "You stay in charge", text: "What agents want to remember waits in the Inbox until you approve it. Every change is kept in history and can be undone." },
  { icon: "code", title: "Skills library", text: "Skills, agents and slash commands in one place, imported from folders or repos, ready for any connected assistant." },
];

const SHORTCUTS: [string, string][] = [
  ["Ctrl+K", "Search memories, notes and commands"],
  ["Ctrl+Shift+M", "Open memory"],
  ["Ctrl+,", "Settings"],
  ["Ctrl+\\", "Show or hide the sidebar"],
];

/** Opens by itself on a first run (until memory is set up), or from the command palette. Loads nothing once it was seen. */
export function Welcome() {
  const requested = useStore((s) => s.welcomeOpen);
  const [firstRun, setFirstRun] = useState(() => !welcomeSeen());
  if (!requested && !firstRun) return null;
  const close = () => {
    markWelcomeSeen();
    setFirstRun(false);
    useStore.getState().setWelcomeOpen(false);
  };
  return <WelcomeGate requested={requested} onClose={close} />;
}

function WelcomeGate({ requested, onClose }: { requested: boolean; onClose: () => void }) {
  const setup = useMemorySetup();
  const complete = setup.info ? setupProgress(setup.steps).complete : null;
  const decision = requested ? "show" : welcomeDecision(welcomeSeen(), complete);

  useEffect(() => {
    if (decision === "skip") markWelcomeSeen(); // an existing user after an update: never interrupt them
  }, [decision]);

  if (decision !== "show") return null;
  return <WelcomeDialog setup={setup} onClose={onClose} />;
}

function WelcomeDialog({ setup, onClose }: { setup: ReturnType<typeof useMemorySetup>; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const dialog = useDialog<HTMLDivElement>(onClose);
  const notesEnabled = useStore((s) => s.notesEnabled);
  const workspace = useStore((s) => s.workspace);
  const progress = setup.info ? setupProgress(setup.steps) : null;
  const last = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3" style={{ background: "rgba(0,0,0,0.4)" }} onMouseDown={onClose}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        tabIndex={-1}
        className="outline-none w-[40rem] max-w-full max-h-[90vh] flex flex-col rounded-lg border shadow-2xl"
        style={{ background: "var(--bg)", ...border }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 pt-4 pb-3 border-b" style={border}>
          <ol className="flex items-center gap-1.5" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i === step ? "step" : undefined} className="h-1.5 w-8 rounded-full" style={{ background: i <= step ? "var(--accent)" : "var(--bg-hover)" }}>
                <span className="sr-only">{`Step ${i + 1} of ${STEPS.length}: ${s}${i < step ? " (done)" : ""}`}</span>
              </li>
            ))}
          </ol>
          <span className="text-xs" style={dim}>
            {step + 1} of {STEPS.length}
          </span>
          <IconButton icon="x" label="Close the welcome tour" className="ml-auto" onClick={onClose} />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {step === 0 && (
            <>
              <h2 id="welcome-title" className="text-xl font-semibold mb-1">Welcome to paperRock</h2>
              <p className="text-sm mb-4" style={dim}>
                Stop repeating yourself to your AI assistants. paperRock remembers what they learn about you and how you work, and gives it back at the start of every session.
              </p>
              <ul className="space-y-3">
                {PARTS.map((p) => (
                  <li key={p.title} className="flex gap-3 rounded border p-3" style={border}>
                    <span className="shrink-0 mt-0.5" style={{ color: "var(--accent)" }}>
                      <Icon name={p.icon} size={18} />
                    </span>
                    <span>
                      <span className="block text-sm font-medium">{p.title}</span>
                      <span className="block text-xs" style={dim}>{p.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {step === 1 && (
            <>
              <h2 id="welcome-title" className="sr-only">Connect your assistant</h2>
              <p className="text-xs mb-3" style={dim}>
                Three steps. paperRock always shows what it will change before it changes it, and you can skip this and finish later in Settings, Agent memory.
              </p>
              <MemorySettings setup={setup} onClose={onClose} />
            </>
          )}

          {step === 2 && (
            <>
              <h2 id="welcome-title" className="text-lg font-semibold mb-1">Markdown notes (optional)</h2>
              <p className="text-sm mb-3" style={dim}>
                paperRock can also be your notes app: a folder of plain <code>.md</code> files with a Notion-like editor, tabs, collections and AI summaries. Your files stay ordinary markdown.
              </p>
              <fieldset className="space-y-2">
                <legend className="sr-only">Notes</legend>
                {[
                  { on: false, title: "Just agent memory", text: "Keep paperRock focused on memory and skills. You can switch notes on any time." },
                  { on: true, title: "Also manage my notes", text: "Adds the notes sidebar and editor for a folder you choose." },
                ].map((o) => (
                  <label key={o.title} className="flex gap-3 rounded border p-3 cursor-pointer" style={{ ...border, background: notesEnabled === o.on ? "var(--accent-soft)" : undefined }}>
                    <input type="radio" name="welcome-notes" className="mt-1" checked={notesEnabled === o.on} onChange={() => useStore.getState().setNotesEnabled(o.on)} />
                    <span>
                      <span className="block text-sm font-medium">{o.title}</span>
                      <span className="block text-xs" style={dim}>{o.text}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {notesEnabled && (
                <div className="mt-3 flex items-center gap-2 text-xs">
                  {workspace ? (
                    <span style={dim}>
                      Notes folder: <span className="break-all">{workspace}</span>
                    </span>
                  ) : (
                    <span style={dim}>No notes folder yet.</span>
                  )}
                  <button type="button" className="px-2.5 py-1 rounded border hover:bg-[var(--bg-hover)]" style={border} onClick={() => void useStore.getState().chooseWorkspace()}>
                    {workspace ? "Choose another…" : "Choose folder…"}
                  </button>
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h2 id="welcome-title" className="text-lg font-semibold mb-1">You're ready</h2>
              <p className="text-sm mb-3" style={dim}>
                {progress?.complete
                  ? "Start a new Claude Code session: it will load your memory and add to it as you work. New memories appear in the Inbox."
                  : `Memory setup is ${progress ? `${progress.done} of ${progress.total}` : "not"} done. Finish it any time in Settings (Ctrl+,), Agent memory, which shows a dot until it is complete.`}
              </p>
              <h3 className="text-xs font-semibold uppercase tracking-wider mb-2" style={dim}>Shortcuts</h3>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {SHORTCUTS.map(([k, label]) => (
                  <div key={k} className="contents">
                    <dt>
                      <kbd className="text-xs px-1.5 py-0.5 rounded border" style={{ ...border, background: "var(--bg-side)" }}>{k}</kbd>
                    </dt>
                    <dd style={dim}>{label}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs mt-4" style={dim}>See this tour again from the command palette (Ctrl+Shift+P): "Show the welcome tour".</p>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 px-5 py-3 border-t" style={border}>
          {step > 0 && (
            <button type="button" className="px-3 py-1.5 rounded text-sm hover:bg-[var(--bg-hover)]" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <div className="flex-1" />
          {step === 1 && !progress?.complete && (
            <button type="button" className="px-3 py-1.5 rounded text-sm hover:bg-[var(--bg-hover)]" style={dim} onClick={() => setStep(2)}>
              Skip for now
            </button>
          )}
          <button
            type="button"
            data-autofocus
            className="px-4 py-1.5 rounded text-sm font-medium text-on-accent"
            style={{ background: "var(--accent)" }}
            onClick={() => (last ? onClose() : setStep(step + 1))}
          >
            {last ? "Start using paperRock" : step === 0 ? "Get started" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
