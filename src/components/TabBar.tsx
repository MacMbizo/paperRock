import { useStore } from "../store";

const stem = (p: string) => p.split("/").pop()!.replace(/\.md$/, "");

/** Open notes as tabs. Click to switch, × or middle-click to close, ⧉ to show a note beside the main one. */
export function TabBar() {
  const tabs = useStore((s) => s.tabs);
  const current = useStore((s) => s.current);
  const split = useStore((s) => s.split);
  const openNote = useStore((s) => s.openNote);
  const closeTab = useStore((s) => s.closeTab);
  const openSplit = useStore((s) => s.openSplit);
  if (tabs.length === 0) return null;

  return (
    <div className="flex overflow-x-auto border-b shrink-0" style={{ borderColor: "var(--border)", background: "var(--bg-side)" }} role="tablist">
      {tabs.map((p) => {
        const active = p === current;
        return (
          <div
            key={p}
            role="tab"
            aria-selected={active}
            title={p}
            className="group flex items-center gap-1 pl-3 pr-1 py-1.5 text-sm cursor-pointer whitespace-nowrap border-r select-none"
            style={{ borderColor: "var(--border)", background: active ? "var(--bg)" : undefined, color: active ? "var(--fg)" : "var(--fg-dim)", boxShadow: active ? "inset 0 -2px 0 var(--accent)" : undefined }}
            onClick={() => openNote(p)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                closeTab(p);
              }
            }}
          >
            <span className="max-w-[12rem] truncate">{stem(p)}</span>
            <button
              className="px-1 rounded opacity-0 group-hover:opacity-100"
              style={{ opacity: split === p ? 1 : undefined, color: split === p ? "var(--accent)" : undefined }}
              title="Show beside the open note"
              aria-label={`Open ${stem(p)} in split view`}
              onClick={(e) => {
                e.stopPropagation();
                openSplit(p);
              }}
            >
              ⧉
            </button>
            <button
              className="px-1 rounded opacity-60 hover:opacity-100"
              title="Close tab (Ctrl+W)"
              aria-label={`Close ${stem(p)}`}
              onClick={(e) => {
                e.stopPropagation();
                closeTab(p);
              }}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
