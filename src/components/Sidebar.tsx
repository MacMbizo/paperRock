import { attentionCount } from "../lib/memory";
import { Icon, IconButton } from "./icons";
import { useState } from "react";
import { useStore } from "../store";
import type { TreeNode } from "../lib/ipc";
import { TEMPLATES } from "../lib/schema";
import { askConfirm, askText } from "../lib/dialogs";
import { useDismiss } from "../lib/useDismiss";
import { open as openDialog } from "@tauri-apps/plugin-dialog";

const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const basenameOf = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

function collectDirs(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.is_dir) {
      out.push(n.path);
      out.push(...collectDirs(n.children));
    }
  }
  return out;
}

function Node({
  node,
  depth,
  allDirs,
  menuFor,
  setMenuFor,
}: {
  node: TreeNode;
  depth: number;
  allDirs: string[];
  menuFor: string | null;
  setMenuFor: (p: string | null) => void;
}) {
  const [open, setOpen] = useState(depth === 0);
  const [moving, setMoving] = useState(false);
  const current = useStore((s) => s.current);
  const openNote = useStore((s) => s.openNote);
  const rename = useStore((s) => s.rename);
  const remove = useStore((s) => s.remove);
  const newNote = useStore((s) => s.newNote);
  const openCollection = useStore((s) => s.openCollection);
  const openBatch = useStore((s) => s.openBatch);
  const pushToast = useStore((s) => s.pushToast);
  const collection = useStore((s) => s.collection);
  const active = current === node.path;
  const menuOpen = menuFor === node.path;
  const closeMenu = () => {
    setMenuFor(null);
    setMoving(false);
  };
  const menuRef = useDismiss(menuOpen, closeMenu);

  const label = node.is_dir ? node.name : node.name.replace(/\.md$/, "");

  const startRename = async () => {
    closeMenu();
    const raw = await askText({
      title: node.is_dir ? "Rename folder" : "Rename note",
      initial: label,
      placeholder: "New name",
      confirmLabel: "Rename",
    });
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (/[\\/]|\.\./.test(trimmed)) {
      pushToast("error", "Names cannot contain slashes or `..`. Use Move to change folders.");
      return;
    }
    const nextName = node.is_dir ? trimmed : trimmed.toLowerCase().endsWith(".md") ? trimmed : `${trimmed}.md`;
    const parent = parentOf(node.path);
    const to = parent ? `${parent}/${nextName}` : nextName;
    if (to !== node.path) await rename(node.path, to);
  };

  const currentParent = parentOf(node.path);
  const moveTargets = ["", ...allDirs].filter((dest) => {
    if (dest === currentParent) return false;
    if (node.is_dir && (dest === node.path || dest.startsWith(node.path + "/"))) return false;
    return true;
  });

  return (
    <div>
      <div
        ref={menuRef}
        className="group relative flex items-center rounded text-sm hover:bg-[var(--bg-hover)]"
        style={{ background: active || collection === node.path || menuOpen ? "var(--bg-hover)" : undefined }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMoving(false);
          setMenuFor(node.path);
        }}
      >
        <button
          type="button"
          className="flex-1 min-w-0 flex items-center gap-1 px-2 py-1 text-left rounded"
          style={{ paddingLeft: 8 + depth * 14 }}
          aria-expanded={node.is_dir ? open : undefined}
          aria-current={active ? "page" : undefined}
          onKeyDown={(e) => {
            if (e.key === "F2") {
              e.preventDefault();
              void startRename();
            }
          }}
          onClick={() => {
            if (!node.is_dir) return openNote(node.path);
            setOpen(!open);
            if (node.has_schema) openCollection(node.path);
          }}
        >
          <span className="w-4 flex justify-center shrink-0" style={{ color: "var(--fg-dim)" }}>
            <Icon name={node.is_dir ? (open ? "chevronDown" : "chevronRight") : "dot"} size={14} />
          </span>
          {node.has_schema && (
            <span className="shrink-0" style={{ color: "var(--fg-dim)" }} title="Collection">
              <Icon name="table" size={13} />
            </span>
          )}
          <span className="truncate">{label}</span>
        </button>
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
          icon="moreHorizontal"
          size={14}
          className={menuOpen ? "!p-1 mr-1 opacity-100 min-w-6 min-h-6 inline-flex items-center justify-center" : "row-actions !p-1 mr-1 min-w-6 min-h-6 inline-flex items-center justify-center"}
          label={`Actions for ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            setMoving(false);
            setMenuFor(menuOpen ? null : node.path);
          }}
        />
        {menuOpen && (
          <div
            role="menu"
            className="absolute right-1 top-full z-40 mt-0.5 w-48 rounded-lg border py-1 shadow-lg text-xs"
            style={{ background: "var(--bg)", borderColor: "var(--border)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              onClick={() => void startRename()}
            >
              <Icon name="pencil" size={13} />
              <span className="flex-1">Rename…</span>
              <span style={{ color: "var(--fg-dim)" }}>F2</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={moveTargets.length === 0}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40"
              onClick={() => setMoving((m) => !m)}
            >
              <Icon name="folderInput" size={13} />
              <span className="flex-1">Move to…</span>
              <Icon name={moving ? "chevronDown" : "chevronRight"} size={12} />
            </button>
            {moving && (
              <div className="max-h-36 overflow-y-auto border-y my-1 py-1" style={{ borderColor: "var(--border)", background: "var(--bg-side)" }}>
                {moveTargets.map((dest) => (
                  <button
                    key={dest || "__root"}
                    type="button"
                    role="menuitem"
                    className="block w-full truncate px-5 py-1 text-left hover:bg-[var(--bg-hover)]"
                    onClick={async () => {
                      closeMenu();
                      const to = dest ? `${dest}/${node.name}` : node.name;
                      await rename(node.path, to);
                    }}
                  >
                    {dest || "Workspace root"}
                  </button>
                ))}
              </div>
            )}
            {node.is_dir && (
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                onClick={() => {
                  closeMenu();
                  openBatch(node.path);
                }}
              >
                <Icon name="wand" size={13} />
                <span>AI organise…</span>
              </button>
            )}
            <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--danger)" }}
              onClick={async () => {
                closeMenu();
                const ok = await askConfirm({
                  title: `Delete ${node.name}?`,
                  message: node.is_dir ? "The folder and everything inside it will be deleted from disk." : "The file will be deleted from disk.",
                  confirmLabel: "Delete",
                  danger: true,
                });
                if (ok) remove(node.path);
              }}
            >
              <Icon name="trash" size={13} />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>
      {node.is_dir && open && node.children.map((c) => <Node key={c.path} node={c} depth={depth + 1} allDirs={allDirs} menuFor={menuFor} setMenuFor={setMenuFor} />)}
    </div>
  );
}

export function Sidebar({ width }: { width: number }) {
  const {
    workspace,
    recentWorkspaces,
    tree,
    graph,
    askOpen,
    memoryOpen,
    memoryTab,
    newNote,
    newFolder,
    createCollection,
    chooseWorkspace,
    openWorkspacePath,
    setAiSettingsOpen,
    openGraph,
    openAsk,
    openDailyNote,
    importDocuments,
    openMemory,
    openPalette,
    toggleSidebar,
    memoryDigest,
    notesEnabled,
    setNotesEnabled,
  } = useStore();
  const attention = attentionCount(memoryDigest);
  const growthAttention = memoryDigest ? (memoryDigest.growth_due ? 1 : 0) + (memoryDigest.focus_due ?? 0) : 0;
  const effectiveMemoryTab =
    memoryTab ??
    (memoryDigest
      ? memoryDigest.inbox > 0
        ? "inbox"
        : memoryDigest.new.length + memoryDigest.updated.length > 0
          ? "changes"
          : "all"
      : "inbox");
  const [picking, setPicking] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const wsRef = useDismiss(wsOpen, () => setWsOpen(false));
  const pickRef = useDismiss(picking, () => setPicking(false));
  const allDirs = collectDirs(tree);

  if (!notesEnabled) {
    const hubItems: { id: NonNullable<typeof memoryTab>; label: string; icon: React.ComponentProps<typeof Icon>["name"]; badge?: number; warn?: boolean }[] = [
      { id: "inbox", label: "Inbox", icon: "memory", badge: memoryDigest?.inbox },
      { id: "decisions", label: "Decisions", icon: "check" },
      { id: "all", label: "All memories", icon: "list" },
      { id: "skills", label: "Toolbox", icon: "code" },
      { id: "projects", label: "Projects", icon: "table" },
      { id: "growth", label: "Growth & nudges", icon: "sprout", badge: growthAttention, warn: true },
      { id: "health", label: "Health", icon: "refresh" },
    ];
    return (
      <aside
        className="shrink-0 flex flex-col border-r"
        style={{ width, background: "var(--bg-side)", borderColor: "var(--border)" }}
      >
        <div className="px-3 pt-3 pb-2 flex items-center gap-2">
          <span
            className="w-6 h-6 rounded-md shrink-0 inline-flex items-center justify-center text-xs font-bold text-on-accent"
            style={{ background: "var(--accent)" }}
            aria-hidden="true"
          >
            pR
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-sm leading-tight truncate">paperRock</div>
            <div className="text-[11px] leading-tight truncate" style={{ color: "var(--fg-dim)" }}>Memory &amp; Skills</div>
          </div>
          <IconButton icon="settings" size={15} label="Settings (Ctrl+,)" onClick={() => setAiSettingsOpen(true)} />
          <IconButton icon="panelLeft" size={15} label="Hide sidebar (Ctrl+\)" onClick={toggleSidebar} />
        </div>

        <div className="px-2.5 pb-2.5">
          <button
            type="button"
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)]"
            style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--fg-dim)" }}
            onClick={() => openPalette("memory")}
          >
            <Icon name="search" size={13} />
            <span className="flex-1 text-left">Search vault or command…</span>
            <kbd className="text-[10px] px-1.5 py-0.5 rounded font-sans" style={{ background: "var(--bg-hover)" }}>Ctrl+K</kbd>
          </button>
        </div>

        <nav aria-label="Memory and Skills Hub" className="flex-1 overflow-y-auto px-2 space-y-0.5 text-sm">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--fg-dim)" }}>
            Vault Hub
          </div>
          {hubItems.map((item) => {
            const active = item.id === "skills" ? effectiveMemoryTab === "skills" || effectiveMemoryTab === "hub" : effectiveMemoryTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-[var(--bg-hover)]"
                style={{
                  background: active ? "var(--accent-soft)" : undefined,
                  color: active ? "var(--accent)" : undefined,
                  fontWeight: active ? 600 : 400,
                }}
                onClick={() => void openMemory(item.id)}
              >
                <span style={{ color: active ? "var(--accent)" : "var(--fg-dim)" }}>
                  <Icon name={item.icon} size={14} />
                </span>
                <span className="flex-1 truncate">{item.label}</span>
                {item.badge ? (
                  <span
                    className="min-w-4 text-[10px] leading-4 text-center px-1.5 rounded-full"
                    style={item.warn ? { background: "var(--warn)", color: "var(--on-warn)" } : { background: "var(--accent)", color: "var(--on-accent)" }}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-2.5 border-t" style={{ borderColor: "var(--border)" }}>
          <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer hover:bg-[var(--bg-hover)]">
            <input type="checkbox" checked={notesEnabled} onChange={(e) => setNotesEnabled(e.target.checked)} />
            <span className="flex-1 truncate">Notes workspace</span>
            <span className="text-[10px]" style={{ color: "var(--fg-dim)" }}>Optional</span>
          </label>
        </div>
      </aside>
    );
  }

  return (
    <aside
      className="shrink-0 flex flex-col border-r"
      style={{ width, background: "var(--bg-side)", borderColor: "var(--border)" }}
    >
      <div ref={wsRef} className="relative px-2.5 pt-3 pb-1.5">
        <button
          type="button"
          aria-expanded={wsOpen}
          aria-haspopup="menu"
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left font-semibold text-sm hover:bg-[var(--bg-hover)]"
          style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
          onClick={() => setWsOpen((o) => !o)}
          title={workspace ? `${workspace} (switch workspace)` : "Open a folder"}
        >
          <span
            className="w-5 h-5 rounded-md shrink-0 inline-flex items-center justify-center text-[11px] font-bold text-on-accent"
            style={{ background: "var(--accent)" }}
            aria-hidden="true"
          >
            {(workspace ? basenameOf(workspace)[0] : "p")?.toLowerCase() ?? "p"}
          </span>
          <span className="flex-1 truncate">{workspace ? basenameOf(workspace) : "Open folder…"}</span>
          <span style={{ color: "var(--fg-dim)" }}>
            <Icon name="chevronDown" size={14} />
          </span>
        </button>
        {wsOpen && (
          <div
            role="menu"
            className="absolute left-2 right-2 top-full z-40 mt-0.5 rounded-lg border py-1 shadow-lg text-xs"
            style={{ background: "var(--bg)", borderColor: "var(--border)" }}
          >
            {recentWorkspaces.length > 0 && (
              <>
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wide" style={{ color: "var(--fg-dim)" }}>
                  Recent workspaces
                </div>
                {recentWorkspaces.map((dir) => {
                  const active = workspace?.toLowerCase() === dir.toLowerCase();
                  return (
                    <button
                      key={dir}
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                      onClick={() => {
                        setWsOpen(false);
                        if (!active) void openWorkspacePath(dir);
                      }}
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block font-medium truncate">{basenameOf(dir)}</span>
                        <span className="block truncate text-[11px]" style={{ color: "var(--fg-dim)" }}>{dir}</span>
                      </span>
                      {active && <Icon name="check" size={13} />}
                    </button>
                  );
                })}
                <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />
              </>
            )}
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              onClick={() => {
                setWsOpen(false);
                void chooseWorkspace();
              }}
            >
              <Icon name="folderInput" size={13} />
              <span>Open folder…</span>
            </button>
          </div>
        )}
      </div>

      <div className="px-2 pb-1.5 flex items-center">
        <IconButton icon="plus" label="New note" onClick={async () => { const n = await askText({ title: "New note", placeholder: "Note name" }); if (n) newNote("", n); }} />
        <IconButton icon="folderPlus" label="New folder" onClick={async () => { const n = await askText({ title: "New folder", placeholder: "Folder name" }); if (n) newFolder(n); }} />
        <div ref={pickRef} className="relative">
          <IconButton icon="table" label="New collection from template" onClick={() => setPicking((p) => !p)} />
          {picking && (
            <div
              className="absolute left-0 top-full z-40 mt-1 w-48 rounded-lg border p-1 shadow-lg text-sm"
              style={{ background: "var(--bg)", borderColor: "var(--border)" }}
            >
              {TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  type="button"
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
        </div>
        <IconButton
          icon="import"
          label="Import Word, HTML or Markdown files"
          onClick={async () => {
            const picked = await openDialog({ multiple: true, filters: [{ name: "Documents", extensions: ["docx", "html", "htm", "md", "txt"] }] });
            if (Array.isArray(picked) && picked.length) importDocuments(picked);
            else if (typeof picked === "string") importDocuments([picked]);
          }}
        />
        <span className="flex-1" />
        <IconButton icon="settings" label="Settings (Ctrl+,)" onClick={() => setAiSettingsOpen(true)} />
        <IconButton icon="panelLeft" label="Hide sidebar (Ctrl+\)" onClick={toggleSidebar} />
      </div>

      <div className="px-2.5 pb-2">
        <button
          type="button"
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)]"
          style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--fg-dim)" }}
          onClick={() => openPalette("text")}
        >
          <Icon name="search" size={13} />
          <span className="flex-1 text-left">Search or command…</span>
          <kbd className="text-[10px] px-1.5 py-0.5 rounded font-sans" style={{ background: "var(--bg-hover)" }}>Ctrl+K</kbd>
        </button>
      </div>

      <div className="px-2 pb-2 mb-2 border-b text-sm space-y-0.5" style={{ borderColor: "var(--border)" }}>
        <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--fg-dim)" }}>
          Workspace
        </div>
        <button
          type="button"
          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--bg-hover)]"
          title={workspace ? "Open or create today's daily note (Ctrl+D)" : "Open a folder to use daily notes"}
          onClick={() => {
            if (workspace) void openDailyNote();
            else void chooseWorkspace();
          }}
        >
          <span style={{ color: "var(--fg-dim)" }}><Icon name="calendar" size={14} /></span>
          <span className="flex-1 truncate">Today&apos;s note</span>
          <span className="text-[10px]" style={{ color: "var(--fg-dim)" }}>Ctrl+D</span>
        </button>
        <button
          type="button"
          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--bg-hover)]"
          style={{
            background: askOpen ? "var(--accent-soft)" : undefined,
            color: askOpen ? "var(--accent)" : undefined,
            fontWeight: askOpen ? 600 : 400,
          }}
          title={workspace ? "Ask questions grounded in your notes (Ctrl+Shift+A)" : "Open a folder to ask your notes"}
          onClick={() => {
            if (workspace) void openAsk();
            else void chooseWorkspace();
          }}
        >
          <span style={{ color: askOpen ? "var(--accent)" : "var(--fg-dim)" }}><Icon name="messageSquare" size={14} /></span>
          <span className="flex-1 truncate">Ask notes</span>
          <span className="text-[10px]" style={{ color: askOpen ? "var(--accent)" : "var(--fg-dim)" }}>Ctrl+⇧A</span>
        </button>
        {memoryDigest && (
          <>
            <button
              type="button"
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--bg-hover)]"
              style={{
                background: memoryOpen && memoryTab !== "growth" && memoryTab !== "skills" && memoryTab !== "hub" ? "var(--accent-soft)" : undefined,
                color: memoryOpen && memoryTab !== "growth" && memoryTab !== "skills" && memoryTab !== "hub" ? "var(--accent)" : undefined,
                fontWeight: memoryOpen && memoryTab !== "growth" && memoryTab !== "skills" && memoryTab !== "hub" ? 600 : 400,
              }}
              onClick={() => void openMemory()}
            >
              <span style={{ color: memoryOpen && memoryTab !== "growth" && memoryTab !== "skills" && memoryTab !== "hub" ? "var(--accent)" : "var(--fg-dim)" }}><Icon name="memory" size={14} /></span>
              <span className="flex-1 truncate">Agent memory</span>
              {attention > 0 && (
                <span className="min-w-4 text-[10px] leading-4 text-center px-1.5 rounded-full text-on-accent" style={{ background: "var(--accent)" }}>
                  {attention}
                </span>
              )}
            </button>
            <button
              type="button"
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--bg-hover)]"
              style={{
                background: memoryOpen && memoryTab === "growth" ? "var(--accent-soft)" : undefined,
                color: memoryOpen && memoryTab === "growth" ? "var(--accent)" : undefined,
                fontWeight: memoryOpen && memoryTab === "growth" ? 600 : 400,
              }}
              onClick={() => void openMemory("growth")}
            >
              <span style={{ color: memoryOpen && memoryTab === "growth" ? "var(--accent)" : "var(--fg-dim)" }}><Icon name="sprout" size={14} /></span>
              <span className="flex-1 truncate">Growth &amp; nudges</span>
              {growthAttention > 0 && (
                <span className="min-w-4 text-[10px] leading-4 text-center px-1.5 rounded-full" style={{ background: "var(--warn)", color: "var(--on-warn)" }}>
                  {growthAttention}
                </span>
              )}
            </button>
            <button
              type="button"
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--bg-hover)]"
              style={{
                background: memoryOpen && (memoryTab === "skills" || memoryTab === "hub") ? "var(--accent-soft)" : undefined,
                color: memoryOpen && (memoryTab === "skills" || memoryTab === "hub") ? "var(--accent)" : undefined,
                fontWeight: memoryOpen && (memoryTab === "skills" || memoryTab === "hub") ? 600 : 400,
              }}
              onClick={() => void openMemory("skills")}
            >
              <span style={{ color: memoryOpen && (memoryTab === "skills" || memoryTab === "hub") ? "var(--accent)" : "var(--fg-dim)" }}><Icon name="code" size={14} /></span>
              <span className="flex-1 truncate">Toolbox</span>
            </button>
          </>
        )}
        <button
          type="button"
          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--bg-hover)]"
          style={{
            background: graph ? "var(--accent-soft)" : undefined,
            color: graph ? "var(--accent)" : undefined,
            fontWeight: graph ? 600 : 400,
          }}
          onClick={() => void openGraph()}
        >
          <span style={{ color: graph ? "var(--accent)" : "var(--fg-dim)" }}><Icon name="graph" size={14} /></span>
          <span className="flex-1 truncate">Link graph</span>
        </button>
      </div>

      <nav aria-label="Notes" className="flex-1 overflow-y-auto px-1 pb-3">
        {tree.map((n) => (
          <Node key={n.path} node={n} depth={0} allDirs={allDirs} menuFor={menuFor} setMenuFor={setMenuFor} />
        ))}
      </nav>

      <div className="p-2.5 border-t" style={{ borderColor: "var(--border)" }}>
        <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer hover:bg-[var(--bg-hover)]">
          <input type="checkbox" checked={notesEnabled} onChange={(e) => setNotesEnabled(e.target.checked)} />
          <span className="flex-1 truncate">Notes workspace</span>
          <span className="text-[10px]" style={{ color: "var(--fg-dim)" }}>Optional</span>
        </label>
      </div>
    </aside>
  );
}
