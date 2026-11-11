import { useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { askConfirm } from "../lib/dialogs";
import { needsSetup } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;
const pre = { background: "var(--bg-side)", border: "1px solid var(--border)" } as const;

/** Make Claude Code load the memory briefing by itself, after showing exactly what will change. */
export function ClaudeSetup({ status, includeLocal, onChanged }: {
  status: ipc.ClaudeSetupStatus | null;
  includeLocal: boolean;
  onChanged: () => void;
}) {
  const [preview, setPreview] = useState<ipc.ClaudeSetupPreview | null>(null);
  const [msg, setMsg] = useState("");

  const review = async () => {
    try {
      setPreview(await ipc.claudeSetupPreview(includeLocal));
      setMsg("");
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const install = async () => {
    try {
      await ipc.claudeSetupInstall(includeLocal);
      setPreview(null);
      setMsg("Done. Start a new Claude Code session to see it work.");
      onChanged();
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const remove = async () => {
    if (!(await askConfirm({ title: "Turn off automatic memory in Claude Code?", message: "This removes only the hook and instruction block paperRock added. Your memories and your other Claude settings are not touched.", confirmLabel: "Turn off" }))) return;
    try {
      await ipc.claudeSetupRemove(includeLocal);
      setMsg("Removed.");
      onChanged();
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const installed = !!status && (status.hook !== "none" || status.claude_md);
  const broken = status?.hook === "error";

  return (
    <div>
      {broken && <p className="text-xs mb-2 text-[var(--danger)]">{status?.error}</p>}
      {preview ? (
        <div>
          <p className="text-xs mb-2">This changes two files in your Claude folder. Originals are backed up first, and only paperRock's own entries are ever changed or removed.</p>
          <div className="text-xs font-medium break-all">{preview.settings_path}</div>
          <p className="text-xs" style={dim}>adds a session-start hook that runs:</p>
          <pre className="text-xs overflow-x-auto rounded p-2 mb-2" style={pre}>{preview.command}</pre>
          <div className="text-xs font-medium break-all">{preview.claude_md_path}</div>
          <p className="text-xs" style={dim}>adds this block:</p>
          <pre className="text-xs overflow-x-auto whitespace-pre-wrap rounded p-2 mb-2 max-h-40" style={pre}>{preview.snippet}</pre>
          <div className="flex gap-2">
            <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={install}>Install</button>
            <button className="px-3 py-1 text-sm" onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {!broken && (
            <button
              className={status && !needsSetup(status) ? "px-2 py-1 rounded border text-xs" : "px-3 py-1 rounded text-on-accent text-sm"}
              style={status && !needsSetup(status) ? { borderColor: "var(--border)" } : { background: "var(--accent)" }}
              onClick={review}
            >
              {status && !needsSetup(status) ? "Review / reinstall…" : installed ? "Review update…" : "Review and set up…"}
            </button>
          )}
          {installed && !broken && <button className="px-2 py-1 text-xs ml-auto" style={{ color: "var(--danger)" }} onClick={remove}>Turn off</button>}
        </div>
      )}
      {msg && <p className="text-xs mt-2" style={dim}>{msg}</p>}
    </div>
  );
}
