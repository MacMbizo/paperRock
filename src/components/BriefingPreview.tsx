import { useEffect, useMemo, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { domainSuggestions, projectNames } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "px-2 py-1 rounded border bg-transparent text-xs";

/** Live previewer showing the exact MCP session-start briefing an agent receives for a project & domain. */
export function BriefingPreview({
  saved,
  onClose,
}: {
  saved: ipc.Memory[];
  onClose: () => void;
}) {
  const projects = useMemo(() => projectNames(saved), [saved]);
  const domains = useMemo(() => domainSuggestions(saved), [saved]);

  const [project, setProject] = useState("");
  const [domain, setDomain] = useState("");
  const [localClient, setLocalClient] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    ipc
      .memoryBriefingPreview(project || undefined, domain.trim() || undefined, localClient)
      .then((out) => {
        if (!live) return;
        setText(out);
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
  }, [project, domain, localClient, refreshTick, saved]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const approxTokens = Math.max(1, Math.ceil(text.length / 4));

  return (
    <div className="ui-card p-3.5 mb-4 space-y-2.5" style={{ background: "var(--bg-side)" }}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="font-semibold text-sm">Session Briefing Preview</div>
        {!loading && !err && (
          <span className="text-xs" style={dim}>
            {text.length.toLocaleString()} chars · ~{approxTokens.toLocaleString()} tokens
          </span>
        )}
        <button type="button" className="ml-auto text-xs underline" style={dim} onClick={onClose}>
          Close
        </button>
      </div>
      <p className="text-xs" style={dim}>
        Inspect the exact markdown delivered by <span className="font-mono">memory_briefing(project, domain)</span> when an IDE opens a session.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs flex items-center gap-1.5" style={dim}>
          <span>Project:</span>
          <select
            className={field}
            style={border}
            aria-label="Preview project scope"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">All / global</option>
            {projects.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </label>

        <label className="text-xs flex items-center gap-1.5 flex-1 min-w-[12rem]" style={dim}>
          <span>Focus domain:</span>
          <input
            className={field + " flex-1"}
            style={border}
            list="briefing-domains"
            placeholder="e.g. mobile, pwa, security"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
          />
          <datalist id="briefing-domains">
            {domains.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>

        <label className="text-xs flex items-center gap-1.5 cursor-pointer" style={dim}>
          <input
            type="checkbox"
            checked={localClient}
            onChange={(e) => setLocalClient(e.target.checked)}
          />
          <span>Local model view</span>
        </label>

        <button
          type="button"
          className="px-2.5 py-1 rounded border text-xs hover:bg-[var(--bg-hover)]"
          style={border}
          onClick={() => setRefreshTick((n) => n + 1)}
        >
          Refresh
        </button>
        <button
          type="button"
          className="px-2.5 py-1 rounded border text-xs hover:bg-[var(--bg-hover)]"
          style={border}
          disabled={!text}
          onClick={() => void copy()}
        >
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>

      {err ? (
        <div role="alert" className="p-2 rounded text-xs error-box">{err}</div>
      ) : loading ? (
        <p className="text-xs" style={dim}>Rendering briefing preview…</p>
      ) : (
        <pre
          className="p-3 rounded border text-xs whitespace-pre-wrap overflow-y-auto max-h-72 font-mono"
          style={{ ...border, background: "var(--bg)" }}
        >
          {text}
        </pre>
      )}
    </div>
  );
}
