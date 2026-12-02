import { create } from "zustand";
import * as ipc from "./lib/ipc";
import { friendlyError } from "./lib/errors";
import { joinFrontmatter, splitFrontmatter } from "./lib/frontmatter";
import { resolveLink } from "./lib/links";
import { askConfirm } from "./lib/dialogs";
import { addTab, closeTab as closeTabPure, dropUnder, isUnder, loadSavedTabs, remapTabs, renameUnder, restoreTabs, saveTabs } from "./lib/tabs";
import { convertForImport, uniquePath } from "./lib/import";
import { alwaysNotice } from "./lib/memory";
import { TEMPLATES, defaultsFor, stringifySchema, type Schema } from "./lib/schema";
import { dailyNotePath, dailyNoteTemplate } from "./lib/daily";
import type { PaletteMode } from "./lib/commands";
import { clampSidebarWidth, clampSplitRatio, loadLayout, saveLayout } from "./lib/layout";

export type MemoryTab =
  | "inbox"
  | "pulse"
  | "changes"
  | "decisions"
  | "all"
  | "skills"
  | "hub"
  | "projects"
  | "growth"
  | "health"
  | "activity"
  | "router";

export interface ToolboxSummary {
  total: number;
  active: number;
  synthesized: number;
  recipes: number;
  stacks: { stack: string; total: number }[];
}

export interface ToastItem {
  id: number;
  kind: "info" | "success" | "error";
  text: string;
}

interface State {
  workspace: string | null;
  recentWorkspaces: string[];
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
  /** true while the Ask Your Notes view is shown */
  askOpen: boolean;
  aiSettingsOpen: boolean;
  /** which settings section to show when the dialog opens (null = the last one used) */
  settingsSection: string | null;
  /** the first-run welcome walkthrough is shown on request (it also opens by itself on a first run) */
  welcomeOpen: boolean;
  setWelcomeOpen: (open: boolean) => void;
  /** the agent-memory inbox/digest workspace view is open */
  memoryOpen: boolean;
  /** optional initial/active tab inside Agent Memory */
  memoryTab: MemoryTab | null;
  /** optional memory slug to focus/expand inside Agent Memory */
  memoryFocusSlug: string | null;
  /** increments when memories are created/updated outside MemoryPanel so listeners refresh */
  memoryVersion: number;
  /** prefilled draft for Save as Agent Memory modal */
  promoteDraft: { notePath: string; text: string } | null;
  /** what needs review in the memory vault (null when there is no vault) */
  memoryDigest: ipc.MemoryDigest | null;
  /** active stack filter inside Toolbox ("all" | "active" | "synthesized" | "recipes" | <StackName>) */
  toolboxStack: string;
  toolboxSummary: ToolboxSummary;
  routerSubtab: "simulator" | "briefing";
  ingestModalOpen: boolean;
  createAction: "memory" | "skills" | "agents" | "commands" | null;
  setToolboxStack: (stack: string) => void;
  setToolboxSummary: (summary: ToolboxSummary) => void;
  setRouterSubtab: (tab: "simulator" | "briefing") => void;
  setIngestModalOpen: (open: boolean) => void;
  setCreateAction: (kind: "memory" | "skills" | "agents" | "commands" | null) => void;
  paletteOpen: boolean;
  paletteMode: PaletteMode;
  sidebarOpen: boolean;
  sidebarWidth: number;
  splitRatio: number;
  notesEnabled: boolean;
  data: Record<string, unknown>;
  body: string;
  /** bumps whenever a note is loaded, so the editor can reset its content */
  loadId: number;
  saveState: "idle" | "saving" | "saved";
  externalChange: boolean;
  toasts: ToastItem[];

  initWorkspace: () => Promise<void>;
  openWorkspacePath: (dir: string) => Promise<void>;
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
  openAsk: () => Promise<void>;
  setAskOpen: (open: boolean) => void;
  openDailyNote: () => Promise<void>;
  openMemory: (tab?: MemoryTab | null, focusSlug?: string | null) => Promise<void>;
  setMemoryOpen: (open: boolean) => void;
  setMemoryTab: (tab: MemoryTab) => void;
  bumpMemoryVersion: () => void;
  openPromoteMemory: (notePath: string, text: string) => void;
  closePromoteMemory: () => void;
  openPalette: (mode?: PaletteMode) => void;
  setPaletteOpen: (open: boolean) => void;
  setPaletteMode: (mode: PaletteMode) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (px: number) => void;
  setSplitRatio: (ratio: number) => void;
  setNotesEnabled: (enabled: boolean) => void;
  /** open Settings straight on a section, e.g. "memory" */
  openSettings: (section: string) => void;
  /** reload the memory digest; with `announce`, flag changed watch-outs in a toast */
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
  rename: (from: string, to: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  handleExternalChange: (ev: ipc.WorkspaceChanged) => Promise<void>;
  reloadCurrent: () => Promise<void>;
  dismissExternalChange: () => void;
  pushToast: (kind: ToastItem["kind"], text: string) => void;
  dismissToast: (id: number) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let nextToastId = 1;
let initPromise: Promise<void> | null = null;
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

export const useStore = create<State>((set, get) => {
  const pushToast = (kind: ToastItem["kind"], text: string) => {
    const id = nextToastId++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
    if (kind !== "error") {
      const t = setTimeout(() => get().dismissToast(id), 5000);
      toastTimers.set(id, t);
    }
  };

  const dismissToast = (id: number) => {
    const t = toastTimers.get(id);
    if (t) {
      clearTimeout(t);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
  };

  const scheduleSave = () => {
    clearTimeout(saveTimer);
    set({ saveState: "saving" });
    saveTimer = setTimeout(async () => {
      saveTimer = undefined;
      const { current, data, body } = get();
      if (!current) return;
      try {
        await ipc.writeNote(current, joinFrontmatter(data, body));
        set({ saveState: "saved" });
      } catch (e) {
        set({ saveState: "idle" });
        pushToast("error", friendlyError(e));
      }
    }, 600);
  };

  const flush = async () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const { current, data, body } = get();
    if (current) {
      await ipc.writeNote(current, joinFrontmatter(data, body));
      set({ saveState: "saved" });
    }
  };

  const guard = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      pushToast("error", friendlyError(e));
    }
  };

  const openWorkspacePath = async (dir: string) =>
    guard(async () => {
      await flush();
      const tree = await ipc.openWorkspace(dir);
      const recentWorkspaces = await ipc.getRecentWorkspaces().catch(() => [dir]);
      const files = new Set<string>();
      const walk = (nodes: ipc.TreeNode[]) => nodes.forEach((n) => (n.is_dir ? walk(n.children) : files.add(n.path)));
      walk(tree);
      const saved = restoreTabs(loadSavedTabs(dir), (p) => files.has(p));
      set({
        workspace: dir,
        recentWorkspaces,
        tree,
        current: null,
        tabs: saved.tabs,
        split: null,
        collection: null,
        batch: null,
        graph: false,
        askOpen: false,
        data: {},
        body: "",
        saveState: "idle",
        externalChange: false,
      });
      if (saved.active) await get().openNote(saved.active);
    });

  const initialLayout = loadLayout();
  const persistLayout = () => {
    const { sidebarOpen, sidebarWidth, splitRatio, notesEnabled } = get();
    saveLayout({ sidebarOpen, sidebarWidth, splitRatio, notesEnabled });
  };

  return {
    workspace: null,
    recentWorkspaces: [],
    tree: [],
    current: null,
    tabs: [],
    split: null,
    collection: null,
    batch: null,
    graph: false,
    askOpen: false,
    aiSettingsOpen: false,
    settingsSection: null,
    welcomeOpen: false,
    setWelcomeOpen: (welcomeOpen) => set({ welcomeOpen }),
    memoryOpen: !initialLayout.notesEnabled,
    memoryTab: null,
    memoryFocusSlug: null,
    memoryVersion: 0,
    promoteDraft: null,
    memoryDigest: null,
    toolboxStack: "all",
    toolboxSummary: { total: 0, active: 0, synthesized: 0, recipes: 0, stacks: [] },
    routerSubtab: "simulator",
    ingestModalOpen: false,
    createAction: null,
    setToolboxStack: (toolboxStack) => set({ toolboxStack }),
    setToolboxSummary: (toolboxSummary) => set({ toolboxSummary }),
    setRouterSubtab: (routerSubtab) => set({ routerSubtab }),
    setIngestModalOpen: (ingestModalOpen) => set({ ingestModalOpen }),
    setCreateAction: (createAction) => set({ createAction }),
    paletteOpen: false,
    paletteMode: "text",
    sidebarOpen: initialLayout.sidebarOpen,
    sidebarWidth: initialLayout.sidebarWidth,
    splitRatio: initialLayout.splitRatio,
    notesEnabled: initialLayout.notesEnabled,
    data: {},
    body: "",
    loadId: 0,
    saveState: "idle",
    externalChange: false,
    toasts: [],

    pushToast,
    dismissToast,
    openWorkspacePath,

    initWorkspace: () => {
      if (initPromise) return initPromise;
      initPromise = (async () => {
        const recentWorkspaces = await ipc.getRecentWorkspaces().catch(() => [] as string[]);
        set({ recentWorkspaces });
        if (get().notesEnabled && !get().workspace && recentWorkspaces[0]) {
          await openWorkspacePath(recentWorkspaces[0]);
        }
      })();
      return initPromise;
    },

    chooseWorkspace: () =>
      guard(async () => {
        const dir = await ipc.pickFolder();
        if (!dir) return;
        await openWorkspacePath(dir);
      }),

    refresh: () => guard(async () => set({ tree: await ipc.listTree() })),

    openNote: (path) =>
      guard(async () => {
        // Flush any pending debounced save so switching notes never drops edits.
        await flush();
        const text = await ipc.readNote(path);
        const { data, body } = splitFrontmatter(text);
        set((s) => ({
          current: path,
          tabs: addTab(s.tabs, path),
          collection: null,
          batch: null,
          graph: false,
          askOpen: false,
          memoryOpen: false,
          data,
          body,
          loadId: s.loadId + 1,
          saveState: "idle",
          externalChange: false,
        }));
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
          set({ current: null, data: {}, body: "", saveState: "idle", externalChange: false });
        }
      }),

    openSplit: (path) => set({ split: path }),
    closeSplit: () => set({ split: null }),

    openCollection: (dir) =>
      guard(async () => {
        await flush();
        set({ collection: dir, batch: null, graph: false, askOpen: false, memoryOpen: false, current: null, data: {}, body: "", saveState: "idle", externalChange: false });
      }),

    openBatch: (dir) =>
      guard(async () => {
        await flush();
        set({ batch: dir, collection: null, graph: false, askOpen: false, memoryOpen: false, current: null, data: {}, body: "", saveState: "idle", externalChange: false });
      }),

    saveNow: async () => {
      await flush();
      if (get().current && get().saveState === "idle") {
        const { current, data, body } = get();
        if (current) {
          await ipc.writeNote(current, joinFrontmatter(data, body));
          set({ saveState: "saved" });
        }
      }
    },

    importDocuments: (paths) =>
      guard(async () => {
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
        if (done.length === 1) await get().openNote(done[0]);
        if (done.length) pushToast("success", `Imported ${done.length} file(s) into the Imported folder.`);
        if (failed.length) pushToast("error", failed.join(" "));
      }),

    openGraph: () =>
      guard(async () => {
        await flush();
        set({ graph: true, batch: null, collection: null, askOpen: false, memoryOpen: false, current: null, data: {}, body: "", saveState: "idle", externalChange: false });
      }),

    openAsk: () =>
      guard(async () => {
        await flush();
        set({ askOpen: true, graph: false, batch: null, collection: null, memoryOpen: false });
      }),

    setAskOpen: (askOpen) => set({ askOpen }),

    openDailyNote: () =>
      guard(async () => {
        if (!get().workspace) return;
        const path = dailyNotePath();
        const hasPath = (nodes: ipc.TreeNode[]): boolean =>
          nodes.some((n) => (n.is_dir ? hasPath(n.children) : n.path.toLowerCase() === path.toLowerCase()));
        if (!hasPath(get().tree)) {
          await ipc.createNote(path);
          await ipc.writeNote(path, dailyNoteTemplate());
          await get().refresh();
        }
        await get().openNote(path);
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

    openMemory: async (tab = null, focusSlug = null) => {
      await flush().catch(() => {});
      set({
        memoryOpen: true,
        memoryTab: tab ?? null,
        memoryFocusSlug: focusSlug ?? null,
        askOpen: false,
        graph: false,
        collection: null,
        batch: null,
      });
    },

    setMemoryOpen: (memoryOpen) => {
      if (memoryOpen) {
        void get().openMemory();
      } else {
        set({ memoryOpen: false });
      }
    },

    setMemoryTab: (memoryTab) => set({ memoryTab, memoryFocusSlug: null }),

    bumpMemoryVersion: () => set((s) => ({ memoryVersion: s.memoryVersion + 1 })),

    openPromoteMemory: (notePath, text) => set({ promoteDraft: { notePath, text } }),

    closePromoteMemory: () => set({ promoteDraft: null }),

    openPalette: (mode = "text") => set({ paletteOpen: true, paletteMode: mode }),

    setPaletteOpen: (paletteOpen) => set({ paletteOpen }),

    setPaletteMode: (paletteMode) => set({ paletteMode }),

    toggleSidebar: () => {
      set((s) => ({ sidebarOpen: !s.sidebarOpen }));
      persistLayout();
    },

    setSidebarWidth: (px) => {
      set({ sidebarWidth: clampSidebarWidth(px) });
      persistLayout();
    },

    setSplitRatio: (ratio) => {
      set({ splitRatio: clampSplitRatio(ratio) });
      persistLayout();
    },

    setNotesEnabled: (notesEnabled) => {
      if (!notesEnabled) {
        void flush().catch(() => {});
        set({ notesEnabled: false, memoryOpen: true, askOpen: false, graph: false, collection: null, batch: null });
      } else {
        set({ notesEnabled: true });
        if (!get().workspace && get().recentWorkspaces[0]) {
          void openWorkspacePath(get().recentWorkspaces[0]);
        }
      }
      persistLayout();
    },

    refreshMemory: async (announce = false) => {
      try {
        const memoryDigest = await ipc.memoryDigest();
        set({ memoryDigest });
        const msg = announce ? alwaysNotice(memoryDigest) : null;
        if (msg) pushToast("info", msg);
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

    rename: (from, to) =>
      guard(async () => {
        await flush();
        const res = await ipc.renameEntry(from, to);
        const { tabs, current, split, collection, batch } = get();
        set({
          tabs: remapTabs(tabs, res.from, res.to),
          current: current ? renameUnder(current, res.from, res.to) : null,
          split: split ? renameUnder(split, res.from, res.to) : null,
          collection: collection ? renameUnder(collection, res.from, res.to) : null,
          batch: batch ? renameUnder(batch, res.from, res.to) : null,
        });
        await get().refresh();
        const label = res.to.split("/").pop()?.replace(/\.md$/i, "") ?? res.to;
        const links = res.updated_links > 0 ? ` (updated links in ${res.updated_links} note${res.updated_links === 1 ? "" : "s"})` : "";
        pushToast("success", `Renamed to "${label}"${links}.`);
      }),

    remove: (path) =>
      guard(async () => {
        await ipc.deleteEntry(path);
        const { current, collection, split, tabs } = get();
        // exact path or inside the deleted folder ("foo" must not match "foobar.md")
        if (current && isUnder(current, path)) set({ current: null, data: {}, body: "", saveState: "idle", externalChange: false });
        if (collection && isUnder(collection, path)) set({ collection: null });
        set({ tabs: dropUnder(tabs, path), split: split && isUnder(split, path) ? null : split });
        await get().refresh();
      }),

    handleExternalChange: async (ev) => {
      if (ev.tree_changed) {
        await get().refresh();
      }
      const cur = get().current;
      if (cur && ev.modified.includes(cur)) {
        if (saveTimer) {
          set({ externalChange: true });
        } else {
          try {
            const text = await ipc.readNote(cur);
            const { data, body } = splitFrontmatter(text);
            set((s) => ({ data, body, loadId: s.loadId + 1, externalChange: false, saveState: "idle" }));
          } catch {
            // file may have been removed concurrently
          }
        }
      }
    },

    reloadCurrent: () =>
      guard(async () => {
        clearTimeout(saveTimer);
        saveTimer = undefined;
        const cur = get().current;
        if (!cur) return;
        const text = await ipc.readNote(cur);
        const { data, body } = splitFrontmatter(text);
        set((s) => ({ data, body, loadId: s.loadId + 1, externalChange: false, saveState: "idle" }));
      }),

    dismissExternalChange: () => {
      set({ externalChange: false });
      scheduleSave();
    },
  };
});

// Remember open tabs per workspace (restored when the folder is opened again).
useStore.subscribe((s, prev) => {
  if (s.workspace && (s.tabs !== prev.tabs || s.current !== prev.current)) {
    saveTabs(s.workspace, { tabs: s.tabs, active: s.current ?? prev.current });
  }
});
