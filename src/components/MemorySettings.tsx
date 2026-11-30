import { useState, type ReactNode } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { memoryCommands } from "../lib/mcp";
import { nextStep, setupProgress, type Step } from "../lib/memorySetup";
import type { MemorySetup } from "../lib/useMemorySetup";
import { askText } from "../lib/dialogs";
import { useStore } from "../store";
import { ClaudeSetup } from "./ClaudeSetup";
import { IdeHubSettings } from "./IdeHubSettings";
import { Icon } from "./icons";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;

const MODES: { id: ipc.MemoryStatus["mode"]; label: string; note: string }[] = [
  { id: "review", label: "Review all", note: "Everything an agent observes waits in the inbox for your approval." },
  { id: "balanced", label: "Balanced", note: "Lessons save straight away; other observations wait for approval." },
  { id: "auto", label: "Auto", note: "Agents save directly (personal profile notes still wait). Every change is in git history." },
];

function StepIcon({ state }: { state: Step["state"] }) {
  const common = "inline-flex items-center justify-center w-5 h-5 rounded-full text-xs shrink-0";
  if (state === "done") return <span className={common} style={{ background: "var(--accent)", color: "var(--on-accent)" }} role="img" aria-label="Done"><Icon name="check" size={12} /></span>;
  if (state === "attention") return <span className={common} style={{ background: "var(--warn)", color: "var(--on-warn)" }} aria-label="Needs attention">!</span>;
  if (state === "blocked") return <span className={common} style={{ border: "1px solid var(--border)", color: "var(--fg-dim)" }}>–</span>;
  return <span className={common} style={{ border: "2px solid var(--accent)" }} />;
}

/** Agent memory: a checklist that shows what's done, opens the next thing to do, and tucks the rest away. */
export function MemorySettings({ setup, onClose }: { setup: MemorySetup; onClose: () => void }) {
  const { info, exe, steps, includeLocal, setIncludeLocal, includeNudges, setIncludeNudges, refresh } = setup;
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [local, setLocal] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [fix, setFix] = useState<string[] | null>(null);
  const [fixing, setFixing] = useState(false);

  if (!info) return <p className="text-sm" style={dim}>{setup.error || "Loading…"}</p>;

  const st = info.status;
  const next = nextStep(steps);
  const progress = setupProgress(steps);
  const expanded = open ?? next?.id ?? null;
  const cmds = info.vault && exe?.[1] ? memoryCommands(exe[0], info.vault, local) : null;

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied(null);
    }
  };

  const chooseVault = async () => {
    const path = await askText({
      title: "Memory vault folder",
      message: "A separate folder for your agent memory. It becomes its own git repo, so you can back it up or sync it privately.",
      initial: info.vault ?? info.suggested,
      confirmLabel: "Use this folder",
    });
    if (!path) return;
    try {
      await ipc.memorySetup(path);
      setMsg("");
      await refresh();
      void useStore.getState().refreshMemory();
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const setMode = async (mode: string) => {
    try {
      await ipc.memorySetMode(mode);
      await refresh();
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const importClaude = async () => {
    try {
      const [imported, skipped] = await ipc.memoryImportClaude();
      setMsg(`Imported ${imported} memories from Claude Code (${skipped} skipped: duplicates, empty or looked like secrets). Your own profile notes stay local-only.`);
      await refresh();
      void useStore.getState().refreshMemory();
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const previewFix = async () => {
    try {
      setFix(await ipc.claudeMcpFixPreview(local));
      setMsg("");
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const runFix = async () => {
    setFixing(true);
    try {
      await ipc.claudeMcpFixRun(local);
      setFix(null);
      setMsg("Connected. Start a new Claude Code session to use it.");
      await refresh();
    } catch (e) {
      setMsg(friendlyError(e));
    } finally {
      setFixing(false);
    }
  };

  const commandBox = (label: string, text: string, note?: string) => (
    <div className="mb-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium">{label}</span>
        {note && <span style={dim}>{note}</span>}
        <button className="ml-auto underline" onClick={() => copy(label, text)}>{copied === label ? "copied" : "copy"}</button>
      </div>
      <pre className="text-xs overflow-x-auto rounded p-2" style={{ background: "var(--bg-side)", border: "1px solid var(--border)" }}>{text}</pre>
    </div>
  );

  const body = (s: Step): ReactNode => {
    if (s.state === "blocked") return null;
    if (s.id === "vault") {
      return s.state === "done" ? (
        <div className="text-xs" style={dim}>
          <span className="break-all">{info.vault}</span> {st.is_repo ? "(git history on)" : "(not a git repo; install git for history)"}{" "}
          <button className="underline" onClick={chooseVault}>change</button>
        </div>
      ) : (
        <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={chooseVault}>Choose folder…</button>
      );
    }
    if (s.id === "connect") {
      if (!cmds) return <p className="text-xs" style={dim}>The server file (paperrock-mcp) is missing next to the app, so there is nothing to register. Reinstalling paperRock restores it.</p>;
      return (
        <>
          {s.state !== "done" && (
            <div className="mb-3">
              {fix ? (
                <>
                  <p className="text-xs mb-1">paperRock will run these with Claude Code's own <code>claude</code> command. Only paperRock memory entries are removed; nothing else in your Claude config is touched.</p>
                  <pre className="text-xs overflow-x-auto whitespace-pre-wrap rounded p-2 mb-2" style={{ background: "var(--bg-side)", border: "1px solid var(--border)" }}>{fix.join("\n")}</pre>
                  <div className="flex gap-2">
                    <button className="px-3 py-1 rounded text-on-accent text-sm disabled:opacity-50" style={{ background: "var(--accent)" }} disabled={fixing} onClick={runFix}>{fixing ? "Running…" : "Run these"}</button>
                    <button className="px-3 py-1 text-sm" disabled={fixing} onClick={() => setFix(null)}>Cancel</button>
                  </div>
                </>
              ) : (
                <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={previewFix}>
                  {s.state === "attention" ? "Fix it for me…" : "Connect for me…"}
                </button>
              )}
            </div>
          )}
          <label className="flex items-center gap-1 text-xs mb-2" style={dim}>
            <input type="checkbox" checked={local} onChange={(e) => { setLocal(e.target.checked); setFix(null); }} /> Claude Code here uses a local model
          </label>
          <details>
            <summary className="text-xs cursor-pointer select-none" style={dim}>{s.state === "done" ? "Show the command" : "Prefer to run it yourself?"}</summary>
            <div className="mt-2">
              {s.state === "attention" && <p className="text-xs mb-2" style={dim}>It is registered for another copy of paperRock. If you just re-run the add command you will see "already exists"; remove the old entry first (from each project that has one): <code>claude mcp remove paperrock-memory -s local</code></p>}
              {commandBox("Command for Claude Code", cmds.add, "registers it for every project")}
              <button className="px-2 py-1 rounded border text-xs" style={border} onClick={refresh}>Check again</button>
            </div>
          </details>
        </>
      );
    }
    return <ClaudeSetup status={setup.claude} includeLocal={includeLocal} includeNudges={includeNudges} onToggleNudges={setIncludeNudges} onChanged={refresh} />;
  };

  return (
    <div>
      <div className="flex items-center mb-1">
        <h3 className="font-semibold">Agent memory</h3>
        <span className="ml-auto text-xs" style={dim}>{progress.done} of {progress.total} set up</span>
      </div>
      <p className="text-xs mb-3" style={dim}>A private vault of what agents learn about you: preferences, corrections, lessons, project context. Plain markdown files in their own folder. Personal notes never go to cloud models unless you promote them.</p>

      <div className="h-1.5 rounded-full mb-3 overflow-hidden" style={{ background: "var(--bg-hover)" }}>
        <div className="h-full rounded-full" style={{ width: `${(progress.done / progress.total) * 100}%`, background: "var(--accent)" }} />
      </div>

      {progress.complete && (
        <div className="rounded border p-3 mb-3 flex items-center gap-3" style={border}>
          <div className="flex-1 text-sm">
            <div className="font-medium">All set</div>
            <div className="text-xs" style={dim}>{st.total} memories{st.inbox > 0 ? `, ${st.inbox} waiting for approval` : ""}. Claude loads your memory at the start of each session.</div>
          </div>
          <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={() => { onClose(); useStore.getState().setMemoryOpen(true); }}>
            Open memory
          </button>
        </div>
      )}

      <ul className="mb-3">
        {steps.map((s) => {
          const isOpen = expanded === s.id && s.state !== "blocked";
          return (
            <li key={s.id} className="rounded border mb-2" style={{ ...border, background: isOpen && next?.id === s.id ? "var(--bg-side)" : undefined }}>
              <button className="w-full text-left px-3 py-2 flex items-start gap-3" onClick={() => setOpen(isOpen ? "" : s.id)} disabled={s.state === "blocked"}>
                <StepIcon state={s.state} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium" style={s.state === "blocked" ? dim : undefined}>{s.title}</span>
                  <span className="block text-xs" style={dim}>{s.detail}</span>
                </span>
                {s.state !== "blocked" && <span className="inline-flex mt-0.5" style={dim}><Icon name={isOpen ? "chevronDown" : "chevronRight"} size={14} /></span>}
              </button>
              {isOpen && <div className="px-3 pb-3 pl-11">{body(s)}</div>}
            </li>
          );
        })}
      </ul>

      {msg && <p className="text-xs mb-3" style={dim}>{msg}</p>}

      {st.exists && (
        <details className="rounded border" style={border}>
          <summary className="px-3 py-2 text-sm cursor-pointer select-none">Advanced</summary>
          <div className="px-3 pb-3">
            <div className="text-xs font-medium mt-1 mb-1">When agents add memories</div>
            <div className="flex gap-1 mb-1" role="radiogroup" aria-label="Write mode">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  role="radio"
                  aria-checked={st.mode === m.id}
                  className="px-2 py-1 rounded border text-xs"
                  style={{ ...border, background: st.mode === m.id ? "var(--bg-hover)" : undefined, fontWeight: st.mode === m.id ? 600 : 400 }}
                  onClick={() => setMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-xs mb-3" style={dim}>{MODES.find((m) => m.id === st.mode)?.note}</p>

            <label className="flex items-start gap-2 text-xs mb-3">
              <input type="checkbox" className="mt-0.5" checked={includeLocal} onChange={(e) => setIncludeLocal(e.target.checked)} />
              <span>Include <strong>local-only</strong> notes in the session-start briefing (only if Claude Code uses a local model; otherwise they would be sent to the provider).</span>
            </label>

            <button className="px-2 py-1 rounded border text-xs mb-3" style={border} onClick={importClaude}>Import existing Claude Code memories</button>

            {cmds && (
              <>
                {commandBox("Session-start briefing command", cmds.briefing, "for a SessionStart hook")}
                {commandBox("JSON config", cmds.json, "for other MCP clients")}
              </>
            )}
          </div>
        </details>
      )}
      {st.exists && <IdeHubSettings />}
    </div>
  );
}
