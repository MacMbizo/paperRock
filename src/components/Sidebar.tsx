import { useState } from "react";
import { useStore } from "../store";
import type { TreeNode } from "../lib/ipc";
import { TEMPLATES } from "../lib/schema";
import { askConfirm, askText } from "../lib/dialogs";
import { open as openDialog } from "@tauri-apps/plugin-dialog";

function Node({ node, depth }: { node: TreeNode; depth: number }) {
  const [open, setOpen] = useState(depth === 0);
  const current = useStore((s) => s.current);
  const openNote = useStore((s) => s.openNote);
  const remove = useStore((s) => s.remove);
  const newNote = useStore((s) => s.newNote);
  const openCollection = useStore((s) => s.openCollection);
  const openBatch = useStore((s) => s.openBatch);
  const collection = useStore((s) => s.collection);
  const active = current === node.path;

  return (
    <div>
      <div
        className="group flex items-center gap-1 rounded px-2 py-1 cursor-pointer text-sm"
        style={{ paddingLeft: 8 + depth * 14, background: active || collection === node.path ? "var(--bg-hover)" : undefined }}
        onClick={() => {
          if (!node.is_dir) return openNote(node.path);
          setOpen(!open);
          if (node.has_schema) openCollection(node.path);
        }}
      >
        <span className="w-4 text-center" style={{ color: "var(--fg-dim)" }}>
          {node.is_dir ? (open ? "▾" : "▸") : "·"}
        </span>
        <span className="flex-1 truncate">{node.has_schema ? "▦ " : ""}{node.is_dir ? node.name : node.name.replace(/\.md$/, "")}</span>
        {node.is_dir && (
          <button
            className="opacity-0 group-hover:opacity-100 px-1"
            title="AI: organise notes in this folder"
            onClick={(e) => {
              e.stopPropagation();
              openBatch(node.path);
            }}
          >
            ✨
          </button>
        )}
        {node.is_dir && (
          <button
            className="opacity-0 group-hover:opacity-100 px-1"
            title="New note in folder"
            onClick={async (e) => {
              e.stopPropagation();
              const n = await askText({ title: "New note", message: `In ${node.name}`, placeholder: "Note name" });
              if (n) newNote(node.path, n);
            }}
          >
            +
          </button>
        )}
        <button
          className="opacity-0 group-hover:opacity-100 px-1"
          title="Delete"
          onClick={async (e) => {
            e.stopPropagation();
            const ok = await askConfirm({
              title: `Delete ${node.name}?`,
              message: node.is_dir ? "The folder and everything inside it will be deleted from disk." : "The file will be deleted from disk.",
              confirmLabel: "Delete",
              danger: true,
            });
            if (ok) remove(node.path);
          }}
        >
          ×
        </button>
      </div>
      {node.is_dir && open && node.children.map((c) => <Node key={c.path} node={c} depth={depth + 1} />)}
    </div>
  );
}

export function Sidebar() {
  const { workspace, tree, newNote, newFolder, createCollection, chooseWorkspace, setAiSettingsOpen, openGraph, importDocuments } = useStore();
  const [picking, setPicking] = useState(false);
  return (
    <aside className="w-64 shrink-0 flex flex-col border-r" style={{ background: "var(--bg-side)", borderColor: "var(--border)" }}>
      <div className="p-3 flex items-center gap-2">
        <button className="flex-1 text-left font-semibold truncate" onClick={chooseWorkspace} title={workspace ?? ""}>
          {workspace ? workspace.split(/[\\/]/).pop() : "paperRock"}
        </button>
        <button title="New note" className="px-1" onClick={async () => { const n = await askText({ title: "New note", placeholder: "Note name" }); if (n) newNote("", n); }}>＋</button>
        <button
          title="Import Word, HTML or Markdown files"
          className="px-1"
          onClick={async () => {
            const picked = await openDialog({ multiple: true, filters: [{ name: "Documents", extensions: ["docx", "html", "htm", "md", "txt"] }] });
            if (Array.isArray(picked) && picked.length) importDocuments(picked);
            else if (typeof picked === "string") importDocuments([picked]);
          }}
        >
          ⤓
        </button>
        <button title="Link graph" className="px-1" onClick={() => openGraph()}>◉</button>
        <button title="Settings" className="px-1" onClick={() => setAiSettingsOpen(true)}>⚙</button>
        <button title="New collection from template" className="px-1" onClick={() => setPicking(!picking)}>▦</button>
        <button title="New folder" className="px-1" onClick={async () => { const n = await askText({ title: "New folder", placeholder: "Folder name" }); if (n) newFolder(n); }}>▣</button>
      </div>
      {picking && (
        <div className="mx-2 mb-2 rounded border p-1 text-sm" style={{ borderColor: "var(--border)" }}>
          {TEMPLATES.map((t) => (
            <button
              key={t.key}
              className="block w-full text-left px-2 py-1 rounded hover:bg-[var(--bg-hover)]"
              onClick={async () => {
                setPicking(false);
                const n = await askText({ title: `New ${t.label.toLowerCase()} collection`, message: "This creates a folder with a schema.", initial: t.schema.name, confirmLabel: "Create" });
                if (n) createCollection(n, t.key);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="px-2 pb-1 text-xs" style={{ color: "var(--fg-dim)" }}>Ctrl+K to search</div>
      <div className="flex-1 overflow-y-auto px-1 pb-3">
        {tree.map((n) => <Node key={n.path} node={n} depth={0} />)}
      </div>
    </aside>
  );
}
