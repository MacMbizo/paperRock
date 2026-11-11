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
import { useEffect, useState } from "react";
import { useStore } from "./store";
import type { TreeNode } from "./lib/ipc";

function hasSchema(nodes: TreeNode[], path: string): boolean {
  for (const n of nodes) {
    if (n.path === path) return n.has_schema;
    if (n.is_dir && path.startsWith(n.path + "/") && hasSchema(n.children, path)) return true;
  }
  return false;
}

export default function App() {
  const { workspace, current, collection, batch, graph, notice, split, closeTab, aiSettingsOpen, setAiSettingsOpen, memoryOpen, setMemoryOpen, refreshMemory, error, chooseWorkspace, openCollection, tree } = useStore();
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  useEffect(() => {
    void refreshMemory(true); // badge, and flag changed watch-outs straight away
  }, [refreshMemory]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w" && current) {
        e.preventDefault();
        closeTab(current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, closeTab]);

  const parent = current?.includes("/") ? current.slice(0, current.lastIndexOf("/")) : null;
  const parentIsCollection = !!parent && hasSchema(tree, parent);

  return (
    <div className="flex h-full">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
      <TabBar />
      <div className="flex-1 flex min-h-0">
      <main className="flex-1 overflow-y-auto min-w-0">
        {error && <div className="m-4 p-2 rounded text-sm bg-red-500/15 text-[var(--danger)]">{error}</div>}
        {notice && <div className="m-4 p-2 rounded text-sm" style={{ background: "var(--bg-hover)" }}>{notice}</div>}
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
          <div className="max-w-3xl mx-auto px-10 py-12">
            <div className="text-xs mb-4" style={{ color: "var(--fg-dim)" }}>
              {parentIsCollection && (
                <button className="mr-2 underline" onClick={() => openCollection(parent!)}>
                  ← {parent}
                </button>
              )}
              {current}
              <button className="ml-3 underline" onClick={() => setHistoryFor(historyFor === current ? null : current)}>
                History
              </button>
              <ExportMenu path={current} />
            </div>
            {historyFor === current && <HistoryPanel key={current} path={current} onClose={() => setHistoryFor(null)} />}
            <Properties />
            <AiPanel />
            <Editor key={current} />
            <Backlinks path={current} />
          </div>
        )}
      </main>
      {workspace && split && <SplitPane key={split} path={split} />}
      </div>
      </div>
      <CommandPalette />
      <DialogHost />
      {memoryOpen && <MemoryPanel onClose={() => setMemoryOpen(false)} />}
      {aiSettingsOpen && <SettingsDialog onClose={() => setAiSettingsOpen(false)} />}
    </div>
  );
}
