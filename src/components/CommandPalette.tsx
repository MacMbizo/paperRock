import { useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import { Command } from "cmdk";
import { searchNotes, semanticSearch, type SearchHit } from "../lib/ipc";
import { scorePct } from "../lib/semantic";
import { useStore } from "../store";

type Mode = "text" | "meaning";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>("text");
  const [hits, setHits] = useState<(SearchHit & { score?: number })[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const openNote = useStore((s) => s.openNote);
  const hasWorkspace = useStore((s) => !!s.workspace);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open || !hasWorkspace) return;
    let cancelled = false;
    // meaning search costs an embedding request per query, so wait a little longer before sending
    const t = setTimeout(
      () => {
        setErr(null);
        const run = mode === "text" ? searchNotes(q) : q.trim().length < 3 ? Promise.resolve([]) : semanticSearch(q, 12);
        run
          .then((h) => !cancelled && setHits(h))
          .catch((e) => {
            if (cancelled) return;
            setHits([]);
            setErr(friendlyError(e));
          });
      },
      mode === "text" ? 120 : 450,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open, hasWorkspace, mode]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/30" onClick={() => setOpen(false)}>
      <Command
        shouldFilter={false}
        className="w-[560px] rounded-lg shadow-2xl overflow-hidden border"
        style={{ background: "var(--bg)", borderColor: "var(--border)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b" style={{ borderColor: "var(--border)" }}>
          <Command.Input
            autoFocus
            value={q}
            onValueChange={setQ}
            placeholder={mode === "text" ? "Search notes…" : "Describe what you are looking for…"}
            className="flex-1 px-4 py-3 bg-transparent outline-none"
          />
          {(["text", "meaning"] as const).map((m) => (
            <button
              key={m}
              className="px-2 py-1 mr-1 rounded text-xs"
              style={{ background: mode === m ? "var(--bg-hover)" : undefined }}
              onClick={() => {
                setMode(m);
                setHits([]);
              }}
            >
              {m}
            </button>
          ))}
        </div>
        <Command.List className="max-h-80 overflow-y-auto p-1">
          {hits.map((h) => (
            <Command.Item
              key={h.path}
              value={h.path}
              onSelect={() => {
                openNote(h.path);
                setOpen(false);
                setQ("");
              }}
              className="px-3 py-2 rounded cursor-pointer text-sm data-[selected=true]:bg-[var(--bg-hover)]"
            >
              <div className="flex gap-2">
                <span className="flex-1">{h.path.replace(/\.md$/, "")}</span>
                {h.score !== undefined && <span className="text-xs" style={{ color: "var(--fg-dim)" }}>{scorePct(h.score)}</span>}
              </div>
              {h.snippet && <div className="truncate text-xs" style={{ color: "var(--fg-dim)" }}>{h.snippet}</div>}
            </Command.Item>
          ))}
          {err && <div className="px-3 py-2 text-sm text-[var(--danger)]">{err}</div>}
          {!err && q && hits.length === 0 && (
            <div className="px-3 py-2 text-sm" style={{ color: "var(--fg-dim)" }}>
              {mode === "meaning" && q.trim().length < 3 ? "Keep typing…" : "No results"}
            </div>
          )}
        </Command.List>
      </Command>
    </div>
  );
}
