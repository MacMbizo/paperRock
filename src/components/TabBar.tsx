import { useStore } from "../store";
import { Icon, IconButton } from "./icons";

const stem = (p: string) => p.split("/").pop()!.replace(/\.md$/, "");

/** Open notes as tabs. Click to switch, the x or middle-click to close, the split icon to show a note beside the main one. */
export function TabBar() {
  const tabs = useStore((s) => s.tabs);
  const current = useStore((s) => s.current);
  const split = useStore((s) => s.split);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const openNote = useStore((s) => s.openNote);
  const closeTab = useStore((s) => s.closeTab);
  const openSplit = useStore((s) => s.openSplit);
  if (tabs.length === 0 && sidebarOpen) return null;

  return (
    <div className="flex items-center overflow-x-auto border-b shrink-0" style={{ borderColor: "var(--border)", background: "var(--bg-side)" }} role="tablist">
      {!sidebarOpen && (
        <IconButton
          icon="panelLeft"
          size={14}
          className="!p-1.5 mx-1 shrink-0"
          label="Show sidebar (Ctrl+\)"
          onClick={toggleSidebar}
        />
      )}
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
            tabIndex={0}
            onClick={() => openNote(p)}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openNote(p);
              }
            }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                closeTab(p);
              }
            }}
          >
            <span className="max-w-[12rem] truncate">{stem(p)}</span>
            <button
              className="p-1 rounded row-actions min-w-6 min-h-6 inline-flex items-center justify-center"
              style={{ opacity: split === p ? 1 : undefined, color: split === p ? "var(--accent)" : undefined }}
              title="Show beside the open note"
              aria-label={`Open ${stem(p)} in split view`}
              onClick={(e) => {
                e.stopPropagation();
                openSplit(p);
              }}
            >
              <Icon name="split" size={13} />
            </button>
            <button
              className="p-1 rounded opacity-60 hover:opacity-100 focus-visible:opacity-100 min-w-6 min-h-6 inline-flex items-center justify-center"
              title="Close tab (Ctrl+W)"
              aria-label={`Close ${stem(p)}`}
              onClick={(e) => {
                e.stopPropagation();
                closeTab(p);
              }}
            >
              <Icon name="x" size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
