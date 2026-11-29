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
import { ToastHost } from "./components/ToastHost";
import { Icon } from "./components/icons";
import { useEffect, useState } from "react";
import { useStore } from "./store";
import type { TreeNode, WorkspaceChanged } from "./lib/ipc";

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
    split,
    data,
    saveState,
    externalChange,
    closeTab,
    openSplit,
    aiSettingsOpen,
    setAiSettingsOpen,
    memoryOpen,
    setMemoryOpen,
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
      if (mod && e.key.toLowerCase() === "w" && current) {
        e.preventDefault();
        closeTab(current);
      } else if (mod && e.key.toLowerCase() === "s" && current) {
        e.preventDefault();
        void saveNow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, closeTab, saveNow]);

  const parent = current?.includes("/") ? current.slice(0, current.lastIndexOf("/")) : null;
  const parentIsCollection = !!parent && hasSchema(tree, parent);
  const noteName = current ? current.split("/").pop()!.replace(/\.md$/, "") : "";
  const propCount = Object.keys(data).length;
  const propsExpanded = current !== null && propsFor === current;
  const aiOpen = current !== null && aiFor === current;
  const historyOpen = current !== null && historyFor === current;

  return (
    <div className="flex h-full">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <TabBar />
        <div className="flex-1 flex min-h-0">
          <main className="flex-1 overflow-y-auto min-w-0">
            {!workspace ? (
              <div className="h-full flex flex-col items-center justify-center gap-3">
                <h1 className="text-3xl font-bold">paperRock</h1>
                <p style={{ color: "var(--fg-dim)" }}>Open a folder of markdown files to begin.</p>
                <button className="px-4 py-2 rounded text-on-accent" style={{ background: "var(--accent)" }} onClick={chooseWorkspace}>
                  Open folder
                </button>
              </div>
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
              <div className="max-w-3xl mx-auto px-10 py-10">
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
                      <span className="ml-2 text-[11px]" style={{ color: "var(--fg-dim)" }}>
                        {saveState === "saving" ? "Saving…" : "Saved"}
                      </span>
                    )}
                  </div>
                  <div className="flex-1" />
                  <div className="flex items-center gap-0.5 flex-wrap">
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
                <Backlinks path={current} />
              </div>
            )}
          </main>
          {workspace && split && <SplitPane key={split} path={split} />}
        </div>
      </div>
      <CommandPalette />
      <ToastHost />
      <DialogHost />
      {memoryOpen && <MemoryPanel onClose={() => setMemoryOpen(false)} />}
      {aiSettingsOpen && <SettingsDialog onClose={() => setAiSettingsOpen(false)} />}
    </div>
  );
}
