import { attentionCount } from "../lib/memory";
import { Icon, IconButton } from "./icons";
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

  const label = node.is_dir ? node.name : node.name.replace(/\.md$/, "");

  return (
    <div>
      <div
        className="group flex items-center rounded text-sm hover:bg-[var(--bg-hover)]"
        style={{ background: active || collection === node.path ? "var(--bg-hover)" : undefined }}
      >
        <button
          type="button"
          className="flex-1 min-w-0 flex items-center gap-1 px-2 py-1 text-left rounded"
          style={{ paddingLeft: 8 + depth * 14 }}
          aria-expanded={node.is_dir ? open : undefined}
          aria-current={active ? "page" : undefined}
          onClick={() => {
            if (!node.is_dir) return openNote(node.path);
            setOpen(!open);
            if (node.has_schema) openCollection(node.path);
          }}
        >
          <span className="w-4 flex justify-center shrink-0" style={{ color: "var(--fg-dim)" }}>
            <Icon name={node.is_dir ? (open ? "chevronDown" : "chevronRight") : "dot"} size={14} />
          </span>
          {node.has_schema && <span className="shrink-0" style={{ color: "var(--fg-dim)" }} title="Collection"><Icon name="table" size={13} /></span>}
          <span className="truncate">{label}</span>
        </button>
        {node.is_dir && (
          <IconButton
            icon="wand"
            size={14}
            className="row-actions !p-1"
            label={`AI: organise notes in ${node.name}`}
            onClick={(e) => {
              e.stopPropagation();
              openBatch(node.path);
            }}
          />
        )}
        {node.is_dir && (
          <IconButton
            icon="plus"
            size={14}
            className="row-actions !p-1"
            label={`New note in ${node.name}`}
            onClick={async (e) => {
              e.stopPropagation();
              const n = await askText({ title: "New note", message: `In ${node.name}`, placeholder: "Note name" });
              if (n) newNote(node.path, n);
            }}
          />
        )}
        <IconButton
          icon="trash"
          size={14}
          className="row-actions !p-1 mr-1"
          label={`Delete ${label}`}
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
        />
      </div>
      {node.is_dir && open && node.children.map((c) => <Node key={c.path} node={c} depth={depth + 1} />)}
    </div>
  );
}

export function Sidebar() {
  const { workspace, tree, newNote, newFolder, createCollection, chooseWorkspace, setAiSettingsOpen, openGraph, importDocuments, setMemoryOpen, memoryDigest } = useStore();
  const attention = attentionCount(memoryDigest);
  const [picking, setPicking] = useState(false);
  return (
    <aside className="w-64 shrink-0 flex flex-col border-r" style={{ background: "var(--bg-side)", borderColor: "var(--border)" }}>
      <div className="px-3 pt-3 pb-1">
        <button className="w-full text-left font-semibold truncate" onClick={chooseWorkspace} title={workspace ? `${workspace} (click to switch folder)` : "Open a folder"}>
          {workspace ? workspace.split(/[\\/]/).pop() : "paperRock"}
        </button>
      </div>
      <div className="px-2 pb-2 flex items-center">
        <IconButton icon="plus" label="New note" onClick={async () => { const n = await askText({ title: "New note", placeholder: "Note name" }); if (n) newNote("", n); }} />
        <IconButton icon="folderPlus" label="New folder" onClick={async () => { const n = await askText({ title: "New folder", placeholder: "Folder name" }); if (n) newFolder(n); }} />
        <IconButton icon="table" label="New collection from template" onClick={() => setPicking(!picking)} />
        <span className="flex-1" />
        <IconButton
          icon="import"
          label="Import Word, HTML or Markdown files"
          onClick={async () => {
            const picked = await openDialog({ multiple: true, filters: [{ name: "Documents", extensions: ["docx", "html", "htm", "md", "txt"] }] });
            if (Array.isArray(picked) && picked.length) importDocuments(picked);
            else if (typeof picked === "string") importDocuments([picked]);
          }}
        />
        <IconButton icon="graph" label="Link graph" onClick={() => openGraph()} />
        {memoryDigest && <IconButton icon="memory" label="Agent memory: inbox and what changed" badge={attention} onClick={() => setMemoryOpen(true)} />}
        <IconButton icon="settings" label="Settings" onClick={() => setAiSettingsOpen(true)} />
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
      <div className="px-2 pb-1 text-xs" style={{ color: "var(--fg-dim)" }}>Ctrl+K to search · Ctrl+W closes a tab</div>
      <nav aria-label="Notes" className="flex-1 overflow-y-auto px-1 pb-3">
        {tree.map((n) => <Node key={n.path} node={n} depth={0} />)}
      </nav>
    </aside>
  );
}
