import { create } from "zustand";
import * as ipc from "./lib/ipc";
import { joinFrontmatter, splitFrontmatter } from "./lib/frontmatter";
import { resolveLink } from "./lib/links";
import { askConfirm } from "./lib/dialogs";
import { addTab, closeTab as closeTabPure, dropUnder, isUnder, loadSavedTabs, restoreTabs, saveTabs } from "./lib/tabs";
import { convertForImport, uniquePath } from "./lib/import";
import { alwaysNotice } from "./lib/memory";
import { TEMPLATES, defaultsFor, stringifySchema, type Schema } from "./lib/schema";

interface State {
  workspace: string | null;
  tree: ipc.TreeNode[];
  current: string | null;
  /** open notes, in tab order */
  tabs: string[];
  /** note shown in the second (split) pane, if any */
  split: string | null;
  /** folder path of the collection being viewed (table/board), or null */
  collection: string | null;
  /** folder being batch-organised by AI, or null */
  batch: string | null;
  /** true while the link graph view is shown */
  graph: boolean;
  aiSettingsOpen: boolean;
  /** which settings section to show when the dialog opens (null = the last one used) */
  settingsSection: string | null;
  /** the agent-memory inbox/digest panel is open */
  memoryOpen: boolean;
  /** what needs review in the memory vault (null when there is no vault) */
  memoryDigest: ipc.MemoryDigest | null;
  data: Record<string, unknown>;
  body: string;
  /** bumps whenever a note is loaded, so the editor can reset its content */
  loadId: number;
  error: string | null;
  /** neutral status message (e.g. import results) */
  notice: string | null;

  chooseWorkspace: () => Promise<void>;
  refresh: () => Promise<void>;
  openNote: (path: string) => Promise<void>;
  closeTab: (path: string) => Promise<void>;
  openSplit: (path: string) => void;
  closeSplit: () => void;
  setBody: (md: string) => void;
  setData: (d: Record<string, unknown>) => void;
  newNote: (dir: string, name: string) => Promise<void>;
  newFolder: (path: string) => Promise<void>;
  openCollection: (dir: string) => Promise<void>;
  openBatch: (dir: string) => Promise<void>;
  openGraph: () => Promise<void>;
  setMemoryOpen: (open: boolean) => void;
  /** open Settings straight on a section, e.g. "memory" */
  openSettings: (section: string) => void;
  /** reload the memory digest; with `announce`, flag changed watch-outs in the notice bar */
  refreshMemory: (announce?: boolean) => Promise<void>;
  /** write any pending debounced edit to disk now */
  saveNow: () => Promise<void>;
  /** convert .docx/.html/.md/.txt files into notes inside the Imported folder */
  importDocuments: (paths: string[]) => Promise<void>;
  /** open the note a [[wiki link]] points to, offering to create it when missing */
  openLink: (target: string) => Promise<void>;
  setAiSettingsOpen: (open: boolean) => void;
  createCollection: (name: string, templateKey: string) => Promise<void>;
  newCollectionNote: (dir: string, name: string, schema: Schema) => Promise<void>;
  remove: (path: string) => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => {
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const { current, data, body } = get();
      if (!current) return;
      try {
        await ipc.writeNote(current, joinFrontmatter(data, body));
      } catch (e) {
        set({ error: String(e) });
      }
    }, 600);
  };

  const flush = async () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const { current, data, body } = get();
    if (current) await ipc.writeNote(current, joinFrontmatter(data, body));
  };

  const guard = async (fn: () => Promise<void>) => {
    try {
      set({ error: null });
      await fn();
    } catch (e) {
      set({ error: String(e) });
    }
  };

  return {
    workspace: null,
    tree: [],
    current: null,
    tabs: [],
    split: null,
    collection: null,
    batch: null,
    graph: false,
    aiSettingsOpen: false,
    settingsSection: null,
    memoryOpen: false,
    memoryDigest: null,
    data: {},
    body: "",
    loadId: 0,
    error: null,
    notice: null,

    chooseWorkspace: () =>
      guard(async () => {
        const dir = await ipc.pickFolder();
        if (!dir) return;
        const tree = await ipc.openWorkspace(dir);
        const files = new Set<string>();
        const walk = (nodes: ipc.TreeNode[]) => nodes.forEach((n) => (n.is_dir ? walk(n.children) : files.add(n.path)));
        walk(tree);
        const saved = restoreTabs(loadSavedTabs(dir), (p) => files.has(p));
        set({ workspace: dir, tree, current: null, tabs: saved.tabs, split: null, collection: null, batch: null, graph: false, data: {}, body: "" });
        if (saved.active) await get().openNote(saved.active);
      }),

    refresh: () => guard(async () => set({ tree: await ipc.listTree() })),

    openNote: (path) =>
      guard(async () => {
        // Flush any pending debounced save so switching notes never drops edits.
        await flush();
        const text = await ipc.readNote(path);
        const { data, body } = splitFrontmatter(text);
        set((s) => ({ notice: null, current: path, tabs: addTab(s.tabs, path), collection: null, batch: null, graph: false, data, body, loadId: s.loadId + 1 }));
      }),

    setBody: (body) => {
      set({ body });
      scheduleSave();
    },
    setData: (data) => {
      set({ data });
      scheduleSave();
    },

    newNote: (dir, name) =>
      guard(async () => {
        const file = name.endsWith(".md") ? name : `${name}.md`;
        const path = dir ? `${dir}/${file}` : file;
        await ipc.createNote(path);
        await get().refresh();
        await get().openNote(path);
      }),

    closeTab: (path) =>
      guard(async () => {
        const { tabs, current } = get();
        const r = closeTabPure(tabs, path, current);
        set({ tabs: r.tabs });
        if (r.next === current) return;
        if (r.next) await get().openNote(r.next);
        else {
          await flush();
          set({ current: null, data: {}, body: "" });
        }
      }),

    openSplit: (path) => set({ split: path }),
    closeSplit: () => set({ split: null }),

    openCollection: (dir) =>
      guard(async () => {
        await flush();
        set({ collection: dir, batch: null, graph: false, current: null, data: {}, body: "" });
      }),

    openBatch: (dir) =>
      guard(async () => {
        await flush();
        set({ batch: dir, collection: null, graph: false, current: null, data: {}, body: "" });
      }),

    saveNow: () => flush(),

    importDocuments: (paths) =>
      guard(async () => {
        set({ notice: null });
        const existing: string[] = [];
        const walk = (nodes: ipc.TreeNode[]) => nodes.forEach((n) => (n.is_dir ? walk(n.children) : existing.push(n.path)));
        walk(get().tree);
        const done: string[] = [];
        const failed: string[] = [];
        for (const p of paths) {
          const file = p.split(/[\\/]/).pop() ?? p;
          try {
            const { name, markdown } = await convertForImport(file, await ipc.importRead(p));
            const target = uniquePath("Imported", name, existing);
            await ipc.createNote(target);
            await ipc.writeNote(target, markdown);
            existing.push(target);
            done.push(target);
          } catch (e) {
            failed.push(`${file}: ${e}`);
          }
        }
        await get().refresh();
        const parts = [done.length ? `Imported ${done.length} file(s) into the Imported folder.` : "", ...failed];
        if (done.length === 1) await get().openNote(done[0]);
        set({ notice: parts.filter(Boolean).join(" ") || "Nothing imported." });
      }),

    openGraph: () =>
      guard(async () => {
        await flush();
        set({ graph: true, batch: null, collection: null, current: null, data: {}, body: "" });
      }),

    openLink: (target) =>
      guard(async () => {
        const index = await ipc.linkIndex();
        const from = get().current ?? undefined;
        const hit = resolveLink(target, index.map((e) => e.path), from);
        if (hit) return get().openNote(hit);
        const name = target.split("#")[0].trim().replace(/\.md$/i, "");
        if (!name || /[<>:"|?*\\]|\.\./.test(name)) throw new Error(`"${target}" is not a valid note name`);
        const create = await askConfirm({ title: `Create "${name}"?`, message: "No note with that name exists yet.", confirmLabel: "Create" });
        if (!create) return;
        const dir = from && from.includes("/") && !name.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
        await get().newNote(dir, name);
      }),

    setAiSettingsOpen: (aiSettingsOpen) => set({ aiSettingsOpen, settingsSection: null }),

    openSettings: (section) => set({ aiSettingsOpen: true, settingsSection: section }),

    setMemoryOpen: (memoryOpen) => set({ memoryOpen }),

    refreshMemory: async (announce = false) => {
      try {
        const memoryDigest = await ipc.memoryDigest();
        set({ memoryDigest });
        const msg = announce ? alwaysNotice(memoryDigest) : null;
        if (msg && !get().notice) set({ notice: msg });
      } catch {
        set({ memoryDigest: null });
      }
    },

    createCollection: (name, templateKey) =>
      guard(async () => {
        const t = TEMPLATES.find((x) => x.key === templateKey);
        if (!t) throw new Error("unknown template");
        await ipc.createFolder(name);
        await ipc.writeNote(`${name}/_schema.yaml`, stringifySchema({ ...t.schema, name }));
        await get().refresh();
        await get().openCollection(name);
      }),

    newCollectionNote: (dir, name, schema) =>
      guard(async () => {
        const file = name.endsWith(".md") ? name : `${name}.md`;
        const path = `${dir}/${file}`;
        await ipc.createNote(path);
        await ipc.writeNote(path, joinFrontmatter(defaultsFor(schema), schema.template ?? ""));
        await get().refresh();
        await get().openNote(path);
      }),

    newFolder: (path) =>
      guard(async () => {
        await ipc.createFolder(path);
        await get().refresh();
      }),

    remove: (path) =>
      guard(async () => {
        await ipc.deleteEntry(path);
        const { current, collection, split, tabs } = get();
        // exact path or inside the deleted folder ("foo" must not match "foobar.md")
        if (current && isUnder(current, path)) set({ current: null, data: {}, body: "" });
        if (collection && isUnder(collection, path)) set({ collection: null });
        set({ tabs: dropUnder(tabs, path), split: split && isUnder(split, path) ? null : split });
        await get().refresh();
      }),
  };
});

// Remember open tabs per workspace (restored when the folder is opened again).
useStore.subscribe((s, prev) => {
  if (s.workspace && (s.tabs !== prev.tabs || s.current !== prev.current)) {
    saveTabs(s.workspace, { tabs: s.tabs, active: s.current ?? prev.current });
  }
});
