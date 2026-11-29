import { useCallback, useEffect, useRef, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { joinFrontmatter, splitFrontmatter } from "../lib/frontmatter";
import { DEFAULT_SPLIT_RATIO } from "../lib/layout";
import { MarkdownEditor } from "./MarkdownEditor";
import { useStore } from "../store";
import { IconButton } from "./icons";

const dim = { color: "var(--fg-dim)" } as const;

/**
 * A second, independent editor beside the main one. It keeps its own text and autosaves on its own.
 * The same note is never editable in both panes at once (that would overwrite edits): while the main pane has
 * it open, this pane waits and reloads the note from disk when it is free again.
 */
export function SplitPane({ path }: { path: string }) {
  const current = useStore((s) => s.current);
  const splitRatio = useStore((s) => s.splitRatio);
  const setSplitRatio = useStore((s) => s.setSplitRatio);
  const openLink = useStore((s) => s.openLink);
  const closeSplit = useStore((s) => s.closeSplit);
  const openNote = useStore((s) => s.openNote);
  const blocked = current === path;

  const [loadKey, setLoadKey] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  const dragging = useRef(false);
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
      setErr(friendlyError(e));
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
      .catch((e) => live && setErr(friendlyError(e)));
    return () => {
      live = false;
      void flush();
    };
  }, [path, blocked, flush]);

  const title = path.split("/").pop()!.replace(/\.md$/, "");

  return (
    <aside
      ref={asideRef}
      className="relative shrink-0 min-w-0 border-l flex flex-col"
      style={{ width: `${Math.round(splitRatio * 1000) / 10}%`, borderColor: "var(--border)" }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize split pane"
        title="Drag to resize · Double-click to reset"
        className="absolute left-0 top-0 bottom-0 w-1.5 -ml-0.5 cursor-col-resize z-10 hover:bg-[var(--accent)]/40"
        onDoubleClick={() => setSplitRatio(DEFAULT_SPLIT_RATIO)}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          const parentRect = asideRef.current?.parentElement?.getBoundingClientRect();
          if (!parentRect || parentRect.width <= 0) return;
          setSplitRatio((parentRect.right - e.clientX) / parentRect.width);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
      />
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
        <IconButton icon="x" size={14} className="!p-1" label="Close split view" onClick={() => closeSplit()} />
      </div>
      <div className="flex-1 overflow-y-auto px-8 py-6">
        {err && <div className="mb-3 p-2 rounded text-sm error-box">{err}</div>}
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
