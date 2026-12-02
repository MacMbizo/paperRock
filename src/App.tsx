import { listen } from "@tauri-apps/api/event";
import { Sidebar } from "./components/Sidebar";
import { Editor } from "./components/Editor";
import { TabBar } from "./components/TabBar";
import { SplitPane } from "./components/SplitPane";
import { Properties } from "./components/Properties";
import { CommandPalette } from "./components/CommandPalette";
import { Collection } from "./components/Collection";
import { AiPanel } from "./components/AiPanel";
import { SettingsDialog } from "./components/SettingsDialog";
import { DialogHost } from "./components/DialogHost";
import { ExportMenu } from "./components/ExportMenu";
import { HistoryPanel } from "./components/HistoryPanel";
import { Backlinks } from "./components/Backlinks";
import { GraphView } from "./components/GraphView";
import { MemoryPanel } from "./components/MemoryPanel";
import { BatchOrganise } from "./components/BatchOrganise";
import { AskNotes } from "./components/AskNotes";
import { PromoteMemoryModal } from "./components/PromoteMemoryModal";
import { ToastHost } from "./components/ToastHost";
import { Welcome } from "./components/Welcome";
import { Icon } from "./components/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "./store";
import type { TreeNode, WorkspaceChanged } from "./lib/ipc";
import { DEFAULT_SIDEBAR_WIDTH } from "./lib/layout";
import { extractOutline, wordStats } from "./lib/outline";
import { useDismiss } from "./lib/useDismiss";
import { useNarrow } from "./lib/useNarrow";

function hasSchema(nodes: TreeNode[], path: string): boolean {
  for (const n of nodes) {
    if (n.path === path) return n.has_schema;
    if (n.is_dir && path.startsWith(n.path + "/") && hasSchema(n.children, path)) return true;
  }
  return false;
}

const utilBtn = "inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--bg-hover)] text-xs";

export default function App() {
  const {
    workspace,
    current,
    collection,
    batch,
    graph,
    askOpen,
    split,
    data,
    body,
    saveState,
    externalChange,
    sidebarOpen,
    sidebarWidth,
    toggleSidebar,
    setSidebarWidth,
    closeTab,
    openSplit,
    aiSettingsOpen,
    setAiSettingsOpen,
    memoryOpen,
    memoryDigest,
    notesEnabled,
    openMemory,
    setMemoryOpen,
    openAsk,
    setAskOpen,
    openDailyNote,
    openPromoteMemory,
    initWorkspace,
    refresh,
    refreshMemory,
    saveNow,
    handleExternalChange,
    reloadCurrent,
    dismissExternalChange,
    chooseWorkspace,
    openCollection,
    tree,
  } = useStore();
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [propsFor, setPropsFor] = useState<string | null>(null);
  const [aiFor, setAiFor] = useState<string | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outlineRef = useDismiss(outlineOpen, () => setOutlineOpen(false));
  const sidebarDragging = useRef(false);
  const narrow = useNarrow();
  const memoryTab = useStore((s) => s.memoryTab);
  const openBeforeNarrow = useRef(false);

  // Narrow window: close the sidebar on the way in (remembering whether it was open) and restore it on the way out,
  // so the saved layout isn't changed just by resizing.
  useEffect(() => {
    const s = useStore.getState();
    if (narrow) {
      openBeforeNarrow.current = s.sidebarOpen;
      if (s.sidebarOpen) s.toggleSidebar();
    } else if (openBeforeNarrow.current && !s.sidebarOpen) {
      openBeforeNarrow.current = false;
      s.toggleSidebar();
    }
  }, [narrow]);

  // Narrow window: picking something in the floating sidebar closes it.
  useEffect(() => {
    const s = useStore.getState();
    if (narrow && s.sidebarOpen) s.toggleSidebar();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to navigation, not to the sidebar opening
  }, [current, collection, batch, graph, askOpen, memoryOpen, memoryTab]);

  useEffect(() => {
    void initWorkspace();
    void refreshMemory(true); // badge, and flag changed watch-outs straight away
  }, [initWorkspace, refreshMemory]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<WorkspaceChanged>("workspace-changed", (e) => {
      if (!cancelled) void handleExternalChange(e.payload);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    const onFocus = () => {
      if (useStore.getState().workspace) void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      unlisten?.();
      window.removeEventListener("focus", onFocus);
    };
  }, [handleExternalChange, refresh]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "w" && current) {
        e.preventDefault();
        void closeTab(current);
      } else if (key === "s" && current) {
        e.preventDefault();
        void saveNow();
      } else if (key === "d" && notesEnabled && workspace) {
        e.preventDefault();
        void openDailyNote();
      } else if (e.shiftKey && key === "a" && notesEnabled && workspace) {
        e.preventDefault();
        if (useStore.getState().askOpen) setAskOpen(false);
        else void openAsk();
      } else if (e.key === "\\") {
        e.preventDefault();
        toggleSidebar();
      } else if (e.shiftKey && key === "m") {
        e.preventDefault();
        if (!useStore.getState().notesEnabled) void openMemory();
        else if (useStore.getState().memoryOpen) setMemoryOpen(false);
        else void openMemory();
      } else if (e.key === ",") {
        e.preventDefault();
        setAiSettingsOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notesEnabled, workspace, current, closeTab, saveNow, openDailyNote, openAsk, setAskOpen, toggleSidebar, openMemory, setMemoryOpen, setAiSettingsOpen]);

  const outline = useMemo(() => (current ? extractOutline(body) : []), [current, body]);
  const stats = useMemo(() => (current ? wordStats(body) : { words: 0, minutes: 0 }), [current, body]);

  const parent = current?.includes("/") ? current.slice(0, current.lastIndexOf("/")) : null;
  const parentIsCollection = !!parent && hasSchema(tree, parent);
  const noteName = current ? current.split("/").pop()!.replace(/\.md$/, "") : "";
  const propCount = Object.keys(data).length;
  const propsExpanded = current !== null && propsFor === current;
  const aiOpen = current !== null && aiFor === current;
  const historyOpen = current !== null && historyFor === current;

  const scrollToHeading = (index: number) => {
    setOutlineOpen(false);
    const headings = document.querySelectorAll("main .editor .ProseMirror h1, main .editor .ProseMirror h2, main .editor .ProseMirror h3");
    const target = headings.item(index);
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const memoryPanelActive = !notesEnabled || memoryOpen;
  const effectiveSidebarWidth = !notesEnabled ? Math.max(sidebarWidth, 252) : sidebarWidth;

  return (
    <div className="flex h-full">
      {sidebarOpen && narrow && (
        <>
          {/* Narrow window: the sidebar floats over the content; click outside or press Esc to close. */}
          <div className="fixed inset-0 z-30 bg-black/30" aria-hidden="true" onClick={toggleSidebar} />
          <div className="fixed inset-y-0 left-0 z-40 flex shadow-xl" onKeyDown={(e) => e.key === "Escape" && toggleSidebar()}>
            <Sidebar width={Math.min(effectiveSidebarWidth, 300)} />
          </div>
        </>
      )}
      {sidebarOpen && !narrow && (
        <>
          <Sidebar width={effectiveSidebarWidth} />
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            title="Drag to resize · Double-click to reset"
            className="w-1 -ml-0.5 shrink-0 cursor-col-resize z-10 hover:bg-[var(--accent)]/40"
            onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
            onPointerDown={(e) => {
              sidebarDragging.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!sidebarDragging.current) return;
              setSidebarWidth(e.clientX);
            }}
            onPointerUp={() => {
              sidebarDragging.current = false;
            }}
          />
        </>
      )}
      <div className="flex-1 flex flex-col min-w-0">
        {notesEnabled && <TabBar />}
        <div className="flex-1 flex min-h-0">
          <main className={memoryPanelActive ? "flex-1 min-w-0 overflow-hidden flex flex-col" : "flex-1 overflow-y-auto min-w-0"}>
            {memoryPanelActive ? (
              <MemoryPanel onClose={() => setMemoryOpen(false)} />
            ) : !workspace ? (
              <div className="h-full flex flex-col items-center justify-center gap-3">
                <h1 className="text-3xl font-bold">paperRock</h1>
                <p style={{ color: "var(--fg-dim)" }}>Open a folder of markdown files to begin.</p>
                <button className="px-4 py-2 rounded text-on-accent" style={{ background: "var(--accent)" }} onClick={chooseWorkspace}>
                  Open folder
                </button>
              </div>
            ) : askOpen ? (
              <AskNotes onClose={() => setAskOpen(false)} />
            ) : graph ? (
              <GraphView />
            ) : batch ? (
              <BatchOrganise key={batch} dir={batch} />
            ) : collection ? (
              <Collection key={collection} dir={collection} />
            ) : !current ? (
              <div className="h-full flex items-center justify-center" style={{ color: "var(--fg-dim)" }}>
                Select or create a note.
              </div>
            ) : (
              <div className="max-w-3xl mx-auto px-4 py-6 md:px-10 md:py-10">
                <div className="flex flex-wrap items-center gap-2 mb-5 pb-2 border-b" style={{ borderColor: "var(--border)" }}>
                  <div className="flex items-center gap-1.5 min-w-0 text-xs" style={{ color: "var(--fg-dim)" }}>
                    {parent && (
                      parentIsCollection ? (
                        <button type="button" className="hover:underline truncate" style={{ color: "var(--accent)" }} onClick={() => openCollection(parent)}>
                          {parent}
                        </button>
                      ) : (
                        <span className="truncate">{parent}</span>
                      )
                    )}
                    {parent && <span aria-hidden="true">/</span>}
                    <span className="font-medium truncate" style={{ color: "var(--fg)" }}>{noteName}</span>
                    {saveState !== "idle" && (
                      <span
                        className="ml-2 px-2 py-0.5 rounded-full text-[11px]"
                        style={
                          saveState === "saved"
                            ? { background: "var(--success-bg)", color: "var(--success)" }
                            : { background: "var(--bg-hover)", color: "var(--fg-dim)" }
                        }
                      >
                        {saveState === "saving" ? "Saving…" : "Saved"}
                      </span>
                    )}
                  </div>
                  <div className="flex-1" />
                  <div className="flex items-center gap-0.5 flex-wrap">
                    {outline.length >= 2 && (
                      <div ref={outlineRef} className="relative">
                        <button
                          type="button"
                          aria-expanded={outlineOpen}
                          aria-haspopup="menu"
                          className={utilBtn}
                          style={{
                            color: outlineOpen ? "var(--fg)" : "var(--fg-dim)",
                            background: outlineOpen ? "var(--bg-hover)" : undefined,
                          }}
                          onClick={() => setOutlineOpen((o) => !o)}
                        >
                          <Icon name="list" size={13} />
                          Outline
                        </button>
                        {outlineOpen && (
                          <div
                            role="menu"
                            className="absolute right-0 z-40 mt-1 w-64 max-h-72 overflow-y-auto rounded-lg border py-1 shadow-lg text-xs"
                            style={{ background: "var(--bg)", borderColor: "var(--border)" }}
                          >
                            {outline.map((h) => (
                              <button
                                key={`${h.index}:${h.text}`}
                                type="button"
                                role="menuitem"
                                className="block w-full truncate py-1 pr-3 text-left hover:bg-[var(--bg-hover)]"
                                style={{
                                  paddingLeft: 10 + (h.level - 1) * 12,
                                  fontWeight: h.level === 1 ? 600 : 400,
                                }}
                                onClick={() => scrollToHeading(h.index)}
                              >
                                {h.text}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      className={utilBtn}
                      style={{
                        color: propsExpanded ? "var(--fg)" : "var(--fg-dim)",
                        background: propsExpanded ? "var(--bg-hover)" : undefined,
                      }}
                      onClick={() => setPropsFor(propsExpanded ? null : current)}
                    >
                      <Icon name="tag" size={13} />
                      Properties{propCount > 0 ? ` (${propCount})` : ""}
                    </button>
                    <button
                      type="button"
                      className={utilBtn}
                      style={{
                        color: aiOpen ? "var(--fg)" : "var(--fg-dim)",
                        background: aiOpen ? "var(--bg-hover)" : undefined,
                      }}
                      onClick={() => setAiFor(aiOpen ? null : current)}
                    >
                      <Icon name="wand" size={13} />
                      AI Assist
                    </button>
                    <button
                      type="button"
                      className={utilBtn}
                      style={{
                        color: historyOpen ? "var(--fg)" : "var(--fg-dim)",
                        background: historyOpen ? "var(--bg-hover)" : undefined,
                      }}
                      onClick={() => setHistoryFor(historyOpen ? null : current)}
                    >
                      <Icon name="clock" size={13} />
                      History
                    </button>
                    <ExportMenu path={current} />
                    {memoryDigest && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs hover:bg-[var(--bg-hover)]"
                        style={{ background: "var(--bg-surface)", borderColor: "var(--border)", color: "var(--fg)" }}
                        title="Save note to Agent memory"
                        onClick={() => openPromoteMemory(current, body.slice(0, 800))}
                      >
                        <Icon name="memory" size={13} />
                        Remember
                      </button>
                    )}
                    <button
                      type="button"
                      className={utilBtn}
                      style={{
                        color: split === current ? "var(--accent)" : "var(--fg-dim)",
                        background: split === current ? "var(--bg-hover)" : undefined,
                      }}
                      title="Show beside the open note"
                      onClick={() => openSplit(current)}
                    >
                      <Icon name="split" size={13} />
                      Split
                    </button>
                  </div>
                </div>

                {externalChange && (
                  <div
                    role="status"
                    className="mb-4 flex items-center gap-2 rounded border px-3 py-2 text-xs"
                    style={{ borderColor: "var(--warn)", background: "var(--warn-bg)" }}
                  >
                    <Icon name="refresh" size={13} />
                    <span className="flex-1">This note changed on disk while you had unsaved edits.</span>
                    <button type="button" className="px-2 py-0.5 rounded font-medium text-on-accent" style={{ background: "var(--accent)" }} onClick={() => void reloadCurrent()}>
                      Reload
                    </button>
                    <button type="button" className="px-2 py-0.5 rounded hover:bg-[var(--bg-hover)]" onClick={dismissExternalChange}>
                      Keep mine
                    </button>
                  </div>
                )}

                {historyOpen && <HistoryPanel key={current} path={current} onClose={() => setHistoryFor(null)} />}
                <Properties expanded={propsExpanded} onToggle={() => setPropsFor(propsExpanded ? null : current)} />
                {aiOpen && <AiPanel notePath={current} onClose={() => setAiFor(null)} />}
                <Editor key={current} />
                {stats.words > 0 && (
                  <div className="mt-6 text-xs" style={{ color: "var(--fg-dim)" }}>
                    {stats.words} {stats.words === 1 ? "word" : "words"} · {stats.minutes} min read
                  </div>
                )}
                <Backlinks path={current} />
              </div>
            )}
          </main>
          {notesEnabled && workspace && split && !narrow && <SplitPane key={split} path={split} />}
        </div>
      </div>
      <CommandPalette />
      <ToastHost />
      <DialogHost />
      <PromoteMemoryModal />
      <Welcome />
      {aiSettingsOpen && <SettingsDialog onClose={() => setAiSettingsOpen(false)} />}
    </div>
  );
}
