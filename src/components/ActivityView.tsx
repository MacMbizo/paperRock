import { useEffect, useMemo, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { agentContributionCounts, buildAgentTimeline } from "../lib/timeline";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;

/** Cross-Agent Activity Timeline showing decisions, skills, and snapshots across Claude, Antigravity, Gemini, Cursor, and you. */
export function ActivityView({
  saved,
  libraryItems,
  onOpenMemory,
  onOpenSkill,
}: {
  saved: ipc.Memory[];
  libraryItems: ipc.LibraryItem[];
  onOpenMemory: (slug: string) => void;
  onOpenSkill: (name: string) => void;
}) {
  const [commits, setCommits] = useState<ipc.Commit[]>([]);
  const [showCommits, setShowCommits] = useState(true);
  const [filterOrigin, setFilterOrigin] = useState("all");
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true;
    ipc
      .memoryVaultHistory(100)
      .then((list) => {
        if (!live) return;
        setCommits(list);
        setErr("");
      })
      .catch((e) => {
        if (!live) return;
        setErr(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [saved, libraryItems]);

  const counts = useMemo(() => agentContributionCounts(saved, libraryItems), [saved, libraryItems]);
  const events = useMemo(
    () => buildAgentTimeline(saved, libraryItems, showCommits ? commits : [], filterOrigin),
    [saved, libraryItems, commits, showCommits, filterOrigin],
  );
  const shown = events.slice(0, visibleLimit);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <p style={dim} className="flex-1 min-w-[14rem]">
          Continuity log across every IDE and assistant writing to your shared vault and skills bank.
        </p>
        <label className="flex items-center gap-1.5 cursor-pointer" style={dim}>
          <input
            type="checkbox"
            checked={showCommits}
            onChange={(e) => setShowCommits(e.target.checked)}
          />
          <span>Include vault git snapshots ({commits.length})</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs" role="navigation" aria-label="Filter timeline by client">
        <button
          type="button"
          className="px-2.5 py-1 rounded-full border"
          style={{
            ...border,
            background: filterOrigin === "all" ? "var(--accent-soft)" : undefined,
            color: filterOrigin === "all" ? "var(--accent)" : "var(--fg-dim)",
            fontWeight: filterOrigin === "all" ? 600 : 400,
          }}
          onClick={() => setFilterOrigin("all")}
        >
          All contributors ({saved.length + libraryItems.filter((i) => i.source === "vault").length})
        </button>
        {counts.map((c) => {
          const active = filterOrigin === c.origin;
          return (
            <button
              key={c.origin}
              type="button"
              className="px-2.5 py-1 rounded-full border"
              style={{
                ...border,
                background: active ? "var(--accent-soft)" : undefined,
                color: active ? "var(--accent)" : "var(--fg-dim)",
                fontWeight: active ? 600 : 400,
              }}
              onClick={() => setFilterOrigin(c.origin)}
            >
              {c.label} ({c.count})
            </button>
          );
        })}
      </div>

      {err && <div role="alert" className="p-2 rounded text-xs error-box">{err}</div>}

      {shown.length === 0 ? (
        <p className="text-sm" style={dim}>No recorded activity matches this filter yet.</p>
      ) : (
        <div className="space-y-1.5">
          {shown.map((ev) => (
            <div key={ev.id} className="ui-card px-3 py-2 flex items-start gap-2.5 text-xs">
              <span
                className="px-1.5 py-0.5 rounded font-medium shrink-0 mt-0.5"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                {ev.originLabel}
              </span>
              <span
                className="px-1.5 py-0.5 rounded shrink-0 mt-0.5 capitalize"
                style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}
              >
                {ev.kind}
              </span>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm truncate">{ev.title}</div>
                <div className="mt-0.5 truncate" style={dim}>{ev.subtitle}</div>
              </div>
              <span className="font-mono text-[11px] shrink-0 mt-0.5" style={dim}>{ev.date}</span>
              {ev.slug && (
                <button
                  type="button"
                  className="px-2 py-0.5 rounded border shrink-0 hover:bg-[var(--bg-hover)]"
                  style={border}
                  onClick={() => onOpenMemory(ev.slug!)}
                >
                  Open
                </button>
              )}
              {ev.skillName && (
                <button
                  type="button"
                  className="px-2 py-0.5 rounded border shrink-0 hover:bg-[var(--bg-hover)]"
                  style={border}
                  onClick={() => onOpenSkill(ev.skillName!)}
                >
                  Open
                </button>
              )}
            </div>
          ))}
          {events.length > shown.length && (
            <button
              type="button"
              className="w-full py-1.5 rounded border text-xs hover:bg-[var(--bg-hover)]"
              style={border}
              onClick={() => setVisibleLimit((n) => n + 80)}
            >
              Show more ({events.length - shown.length} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
