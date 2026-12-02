import { useEffect, useState } from "react";
import * as ipc from "../lib/ipc";
import { friendlyError } from "../lib/errors";
import { Icon } from "./icons";

/** Calm Vault Pulse home view shown when Inbox is empty or explicitly selected. */
export function VaultPulseView({
  savedCount,
  capabilitiesCount,
  inboxCount,
  ideStatuses,
  onOpenInbox,
  onOpenIngest,
  onOpenRouter,
  onOpenToolbox,
  onOpenSettings,
}: {
  savedCount: number;
  capabilitiesCount: number;
  inboxCount: number;
  ideStatuses: ipc.IdeClientStatus[];
  onOpenInbox: () => void;
  onOpenIngest: () => void;
  onOpenRouter: () => void;
  onOpenToolbox: () => void;
  onOpenSettings: () => void;
}) {
  const [commits, setCommits] = useState<ipc.Commit[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true;
    ipc
      .memoryVaultHistory(8)
      .then((rows) => {
        if (!live) return;
        setCommits(rows);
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
  }, []);

  const connectedIdes = ideStatuses.filter((c) => c.status === "current" || c.status === "stale");

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="ui-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {inboxCount === 0 ? (
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium" style={{ background: "var(--mint-bg)", color: "var(--mint)" }}>
              ● All Caught Up · Vault Active
            </span>
          ) : (
            <button
              type="button"
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium text-on-accent"
              style={{ background: "var(--accent)" }}
              onClick={onOpenInbox}
            >
              {inboxCount} waiting in Inbox →
            </button>
          )}
          <button
            type="button"
            className="text-xs underline"
            style={{ color: "var(--fg-dim)" }}
            onClick={onOpenSettings}
          >
            {connectedIdes.length} IDE hook(s) configured
          </button>
        </div>

        <div>
          <h2 className="text-lg font-semibold">Shared Context &amp; Capabilities Ready</h2>
          <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--fg-dim)" }}>
            Your curated memories, playbooks, and cached toolkits are shared live across connected AI clients over MCP. Drop new repositories anytime or verify what an AI receives for a task.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border p-3" style={{ borderColor: "var(--border)", background: "var(--bg-surface-2)" }}>
            <div style={{ color: "var(--fg-dim)" }}>Saved Memories</div>
            <div className="text-xl font-bold pr-num mt-0.5">{savedCount}</div>
          </div>
          <div className="rounded-lg border p-3" style={{ borderColor: "var(--border)", background: "var(--bg-surface-2)" }}>
            <div style={{ color: "var(--fg-dim)" }}>Toolbox Capabilities</div>
            <div className="text-xl font-bold pr-num mt-0.5">{capabilitiesCount}</div>
          </div>
          <div className="rounded-lg border p-3" style={{ borderColor: "var(--border)", background: "var(--bg-surface-2)" }}>
            <div style={{ color: "var(--fg-dim)" }}>Connected IDEs</div>
            <div className="text-xl font-bold pr-num mt-0.5" style={{ color: "var(--mint)" }}>
              {connectedIdes.length}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs pt-1">
          <button
            type="button"
            className="rounded-lg border p-3 text-left hover:bg-[var(--bg-hover)]"
            style={{ borderColor: "var(--border-strong)", background: "var(--bg-surface-2)" }}
            onClick={onOpenIngest}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <Icon name="plus" size={13} />
              Drop a repo or link
            </div>
            <div className="mt-1" style={{ color: "var(--fg-dim)" }}>Auto-sort skills &amp; toolkits into stacks</div>
          </button>
          <button
            type="button"
            className="rounded-lg border p-3 text-left hover:bg-[var(--bg-hover)]"
            style={{ borderColor: "var(--border-strong)", background: "var(--bg-surface-2)" }}
            onClick={onOpenRouter}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <Icon name="compass" size={13} />
              Test AI Router
            </div>
            <div className="mt-1" style={{ color: "var(--fg-dim)" }}>Simulate live hub_plan(task) routing</div>
          </button>
          <button
            type="button"
            className="rounded-lg border p-3 text-left hover:bg-[var(--bg-hover)]"
            style={{ borderColor: "var(--border-strong)", background: "var(--bg-surface-2)" }}
            onClick={onOpenToolbox}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <Icon name="grid" size={13} />
              Browse Toolbox
            </div>
            <div className="mt-1" style={{ color: "var(--fg-dim)" }}>Inspect recipes, playbooks &amp; toolkits</div>
          </button>
        </div>
      </div>

      <div className="ui-card p-4 space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Recent Vault Activity</span>
          <span style={{ color: "var(--fg-dim)" }}>Git-backed history</span>
        </div>
        {loading ? (
          <div className="space-y-2 pt-1">
            <div className="h-6 rounded pr-skel" />
            <div className="h-6 rounded pr-skel" />
            <div className="h-6 rounded pr-skel" />
          </div>
        ) : err ? (
          <div className="p-2.5 rounded error-box">{err}</div>
        ) : commits.length === 0 ? (
          <p style={{ color: "var(--fg-dim)" }}>No recent vault commits recorded yet.</p>
        ) : (
          <div className="divide-y" style={{ borderColor: "var(--border)" }}>
            {commits.map((c) => (
              <div key={c.hash} className="py-2 flex items-center justify-between gap-3" style={{ borderColor: "var(--border)" }}>
                <span className="truncate">{c.message}</span>
                <span className="font-mono shrink-0" style={{ color: "var(--fg-dim)" }}>{c.date}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
