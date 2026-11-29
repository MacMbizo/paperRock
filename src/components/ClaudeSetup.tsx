import { useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { askConfirm } from "../lib/dialogs";
import { needsSetup } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;
const pre = { background: "var(--bg-side)", border: "1px solid var(--border)" } as const;

/** Make Claude Code load the memory briefing by itself, after showing exactly what will change. */
export function ClaudeSetup({ status, includeLocal, includeNudges, onToggleNudges, onChanged }: {
  status: ipc.ClaudeSetupStatus | null;
  includeLocal: boolean;
  includeNudges: boolean;
  onToggleNudges: (v: boolean) => void;
  onChanged: () => void;
}) {
  const [preview, setPreview] = useState<ipc.ClaudeSetupPreview | null>(null);
  const [msg, setMsg] = useState("");

  const review = async () => {
    try {
      setPreview(await ipc.claudeSetupPreview(includeLocal, includeNudges));
      setMsg("");
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const install = async () => {
    try {
      await ipc.claudeSetupInstall(includeLocal, includeNudges);
      setPreview(null);
      setMsg("Done. Start a new Claude Code session to see it work.");
      onChanged();
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const remove = async () => {
    if (!(await askConfirm({ title: "Turn off automatic memory in Claude Code?", message: "This removes only the hooks and instruction block paperRock added. Your memories and your other Claude settings are not touched.", confirmLabel: "Turn off" }))) return;
    try {
      await ipc.claudeSetupRemove(includeLocal);
      onToggleNudges(false);
      setMsg("Removed.");
      onChanged();
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const installed = !!status && (status.hook !== "none" || status.prompt_hook !== "none" || status.tool_hook !== "none" || status.claude_md);
  const broken = status?.hook === "error";
  const nudgesCurrent = !!status && status.prompt_hook === "current" && status.tool_hook === "current";
  const nudgesOutdated = !!status && (status.prompt_hook === "outdated" || status.tool_hook === "outdated");

  return (
    <div>
      {broken && <p className="text-xs mb-2 text-[var(--danger)]">{status?.error}</p>}
      <label className="flex items-start gap-2 text-xs mb-2">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={includeNudges}
          onChange={(e) => {
            onToggleNudges(e.target.checked);
            setPreview(null);
          }}
        />
        <span>
          Real-time contextual nudges (<code>UserPromptSubmit</code> + file/commit <code>PreToolUse</code> hooks)
          {nudgesCurrent ? " — active" : nudgesOutdated ? " — update available" : ""}
        </span>
      </label>
      {preview ? (
        <div>
          <p className="text-xs mb-2">This changes two files in your Claude folder. Originals are backed up first, and only paperRock's own entries are ever changed or removed.</p>
          <div className="text-xs font-medium break-all">{preview.settings_path}</div>
          <p className="text-xs" style={dim}>adds a session-start hook that runs:</p>
          <pre className="text-xs overflow-x-auto rounded p-2 mb-2" style={pre}>{preview.command}</pre>
          {preview.prompt_command && (
            <>
              <p className="text-xs" style={dim}>adds a prompt-matching hook (UserPromptSubmit):</p>
              <pre className="text-xs overflow-x-auto rounded p-2 mb-2" style={pre}>{preview.prompt_command}</pre>
            </>
          )}
          {preview.tool_command && (
            <>
              <p className="text-xs" style={dim}>adds a file/command hook (PreToolUse):</p>
              <pre className="text-xs overflow-x-auto rounded p-2 mb-2" style={pre}>{preview.tool_command}</pre>
            </>
          )}
          <div className="text-xs font-medium break-all">{preview.claude_md_path}</div>
          <p className="text-xs" style={dim}>adds this block:</p>
          <pre className="text-xs overflow-x-auto whitespace-pre-wrap rounded p-2 mb-2 max-h-40" style={pre}>{preview.snippet}</pre>
          <div className="flex gap-2">
            <button type="button" className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={install}>Install</button>
            <button type="button" className="px-3 py-1 text-sm" onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {!broken && (
            <button
              type="button"
              className={status && !needsSetup(status) ? "px-2 py-1 rounded border text-xs" : "px-3 py-1 rounded text-on-accent text-sm"}
              style={status && !needsSetup(status) ? { borderColor: "var(--border)" } : { background: "var(--accent)" }}
              onClick={review}
            >
              {status && !needsSetup(status) ? "Review / reinstall…" : installed ? "Review update…" : "Review and set up…"}
            </button>
          )}
          {installed && !broken && <button type="button" className="px-2 py-1 text-xs ml-auto" style={{ color: "var(--danger)" }} onClick={remove}>Turn off</button>}
        </div>
      )}
      {msg && <p className="text-xs mt-2" style={dim}>{msg}</p>}
    </div>
  );
}
