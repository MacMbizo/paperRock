import { useCallback, useEffect, useRef, useState } from "react";
import * as ipc from "../lib/ipc";
import { joinFrontmatter, splitFrontmatter } from "../lib/frontmatter";
import { MarkdownEditor } from "./MarkdownEditor";
import { useStore } from "../store";

const dim = { color: "var(--fg-dim)" } as const;

/**
 * A second, independent editor beside the main one. It keeps its own text and autosaves on its own.
 * The same note is never editable in both panes at once (that would overwrite edits): while the main pane has
 * it open, this pane waits and reloads the note from disk when it is free again.
 */
export function SplitPane({ path }: { path: string }) {
  const current = useStore((s) => s.current);
  const openLink = useStore((s) => s.openLink);
  const closeSplit = useStore((s) => s.closeSplit);
  const openNote = useStore((s) => s.openNote);
  const blocked = current === path;

  const [loadKey, setLoadKey] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const data = useRef<Record<string, unknown>>({});
  const body = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    try {
      await ipc.writeNote(path, joinFrontmatter(data.current, body.current));
    } catch (e) {
      setErr(String(e));
    }
  }, [path]);

  // Load (or reload) the note whenever it is free to edit; write out pending edits before letting go.
  useEffect(() => {
    if (blocked) return;
    let live = true;
    ipc
      .readNote(path)
      .then((text) => {
        if (!live) return;
        const s = splitFrontmatter(text);
        data.current = s.data;
        body.current = s.body;
        dirty.current = false;
        setErr(null);
        setLoadKey((k) => k + 1);
      })
      .catch((e) => live && setErr(String(e)));
    return () => {
      live = false;
      void flush();
    };
  }, [path, blocked, flush]);

  const title = path.split("/").pop()!.replace(/\.md$/, "");

  return (
    <aside className="w-1/2 min-w-0 border-l flex flex-col" style={{ borderColor: "var(--border)" }}>
      <div className="flex items-center gap-2 px-4 py-1.5 text-xs border-b shrink-0" style={{ borderColor: "var(--border)", background: "var(--bg-side)", ...dim }}>
        <span className="truncate flex-1" title={path}>Split · {title}</span>
        <button
          className="underline"
          title="Make this the main note"
          onClick={async () => {
            await flush();
            closeSplit();
            await openNote(path);
          }}
        >
          open in main
        </button>
        <button className="px-1" title="Close split view" aria-label="Close split view" onClick={() => closeSplit()}>×</button>
      </div>
      <div className="flex-1 overflow-y-auto px-8 py-6">
        {err && <div className="mb-3 p-2 rounded text-sm bg-red-500/15 text-[var(--danger)]">{err}</div>}
        {blocked ? (
          <p className="text-sm" style={dim}>This note is open in the main pane. Pick a different tab there to edit it here.</p>
        ) : (
          <MarkdownEditor
            resetKey={`${path}:${loadKey}`}
            getInitial={() => body.current}
            onChange={(md) => {
              body.current = md;
              dirty.current = true;
              clearTimeout(timer.current);
              timer.current = setTimeout(() => void flush(), 600);
            }}
            onOpenLink={openLink}
          />
        )}
      </div>
    </aside>
  );
}
