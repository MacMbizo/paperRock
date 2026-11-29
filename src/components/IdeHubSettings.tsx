import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;

const STATUS_META: Record<ipc.IdeClientStatus["status"], { label: string; bg: string; color: string }> = {
  current: { label: "Connected", bg: "var(--accent-soft)", color: "var(--accent)" },
  stale: { label: "Update needed", bg: "var(--warn-bg, rgba(234,179,8,0.14))", color: "var(--warn)" },
  none: { label: "Not connected", bg: "var(--bg-hover)", color: "var(--fg-dim)" },
  error: { label: "Config error", bg: "var(--danger-bg, rgba(220,38,38,0.12))", color: "var(--danger)" },
};

/** Universal Multi-IDE MCP Setup Hub: inspect, connect, update, or remove paperrock-memory across IDEs & CLIs. */
export function IdeHubSettings() {
  const [clients, setClients] = useState<ipc.IdeClientStatus[]>([]);
  const [localClient, setLocalClient] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  const refresh = useCallback(async (local: boolean) => {
    try {
      const list = await ipc.ideMcpStatuses(local);
      setClients(list);
      setErr("");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    ipc
      .ideMcpStatuses(localClient)
      .then((list) => {
        if (!live) return;
        setClients(list);
        setErr("");
        setLoading(false);
      })
      .catch((e) => {
        if (!live) return;
        setErr(friendlyError(e));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [localClient]);

  const install = async (c: ipc.IdeClientStatus) => {
    setBusyId(c.id);
    setErr("");
    setMsg("");
    try {
      const updated = await ipc.ideMcpInstall(c.id, localClient);
      setClients((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setMsg(`Connected ${c.name} to your paperRock memory & skills vault. Restart ${c.name} to pick up the MCP server.`);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (c: ipc.IdeClientStatus) => {
    setBusyId(c.id);
    setErr("");
    setMsg("");
    try {
      const updated = await ipc.ideMcpRemove(c.id, localClient);
      setClients((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setMsg(`Disconnected ${c.name} (original config backed up).`);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  };

  const copySnippet = async (c: ipc.IdeClientStatus) => {
    try {
      await navigator.clipboard.writeText(c.snippet);
      setCopiedId(c.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === c.id ? null : cur)), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const connectedCount = clients.filter((c) => c.status === "current").length;

  return (
    <div className="mt-4 pt-3 border-t" style={border}>
      <div className="flex items-center gap-2 mb-1">
        <h4 className="font-semibold text-sm">Connected IDEs &amp; Agents</h4>
        {clients.length > 0 && (
          <span className="text-xs ml-auto" style={dim}>
            {connectedCount} of {clients.length} connected
          </span>
        )}
      </div>
      <p className="text-xs mb-2.5" style={dim}>
        Register <span className="font-mono">paperrock-memory</span> in one click so Antigravity, Gemini CLI, Cursor, Windsurf, VS Code, Trae AI, Codex, and Claude Code share the same central vault and skills bank.
      </p>

      <div className="flex flex-wrap items-center gap-3 mb-2.5 text-xs">
        <label className="flex items-center gap-1.5 cursor-pointer" style={dim}>
          <input
            type="checkbox"
            checked={localClient}
            onChange={(e) => setLocalClient(e.target.checked)}
          />
          <span>Client runs local models (<span className="font-mono">--trust local</span>)</span>
        </label>
        <button
          type="button"
          className="ml-auto px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
          style={border}
          onClick={() => void refresh(localClient)}
        >
          Refresh status
        </button>
      </div>

      {err && <div role="alert" className="mb-2.5 p-2 rounded text-xs error-box">{err}</div>}
      {msg && <p className="text-xs mb-2.5" style={{ color: "var(--accent)" }}>{msg}</p>}

      {loading ? (
        <p className="text-xs" style={dim}>Checking installed IDEs and MCP configs…</p>
      ) : (
        <div className="space-y-2">
          {clients.map((c) => {
            const st = STATUS_META[c.status];
            const busy = busyId === c.id;
            return (
              <div key={c.id} className="rounded border p-2.5 text-xs space-y-1.5" style={border}>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm">{c.name}</span>
                  {c.detected && (
                    <span className="px-1.5 py-0.5 rounded text-[11px]" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
                      Detected
                    </span>
                  )}
                  <span className="px-1.5 py-0.5 rounded text-[11px] font-medium" style={{ background: st.bg, color: st.color }}>
                    {st.label}
                  </span>
                  <div className="ml-auto flex items-center gap-1.5">
                    {c.can_install ? (
                      <>
                        {c.status !== "current" && (
                          <button
                            type="button"
                            className="px-2.5 py-1 rounded text-on-accent text-xs disabled:opacity-50"
                            style={{ background: "var(--accent)" }}
                            disabled={busy || c.status === "error"}
                            onClick={() => void install(c)}
                          >
                            {busy ? "Working…" : c.status === "stale" ? "Update" : "Connect"}
                          </button>
                        )}
                        {(c.status === "current" || c.status === "stale") && (
                          <button
                            type="button"
                            className="px-2 py-1 rounded border text-xs disabled:opacity-50"
                            style={border}
                            disabled={busy}
                            onClick={() => void remove(c)}
                          >
                            Disconnect
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="text-[11px]" style={dim}>Managed above via Claude CLI</span>
                    )}
                  </div>
                </div>
                <div className="font-mono text-[11px] break-all" style={dim}>{c.config_path}</div>
                {c.error && (
                  <div className="text-[11px]" style={{ color: "var(--danger)" }}>
                    {c.error}
                  </div>
                )}
                <details>
                  <summary className="cursor-pointer select-none" style={dim}>
                    Show MCP config snippet
                  </summary>
                  <div className="mt-1.5">
                    <div className="flex justify-end mb-1">
                      <button type="button" className="underline text-[11px]" onClick={() => void copySnippet(c)}>
                        {copiedId === c.id ? "Copied!" : "Copy snippet"}
                      </button>
                    </div>
                    <pre className="p-2 rounded border overflow-x-auto text-[11px]" style={{ ...border, background: "var(--bg-side)" }}>
                      {c.snippet}
                    </pre>
                  </div>
                </details>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
