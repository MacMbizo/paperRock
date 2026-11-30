import { useEffect, useState } from "react";
import { Command } from "cmdk";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { filterCommands, parsePaletteInput, type PaletteAction, type PaletteMode } from "../lib/commands";
import { askText } from "../lib/dialogs";
import { TYPE_LABELS, matchesQuery, memoryTitle } from "../lib/memory";
import { scorePct } from "../lib/semantic";
import { applyTheme, loadTheme, MODES, nextStyle, saveTheme, STYLES } from "../lib/theme";
import { useStore } from "../store";

const MODES_ORDER: { id: PaletteMode; label: string; hint: string }[] = [
  { id: "text", label: "Notes", hint: "Search notes by keyword…" },
  { id: "meaning", label: "Meaning", hint: "Describe what you are looking for…" },
  { id: "memory", label: "Memory", hint: "Search saved memories & inbox…" },
  { id: "commands", label: "Commands", hint: "Type a command…" },
];

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen);
  const explicitMode = useStore((s) => s.paletteMode);
  const setOpen = useStore((s) => s.setPaletteOpen);
  const setExplicitMode = useStore((s) => s.setPaletteMode);
  const openPalette = useStore((s) => s.openPalette);
  const openNote = useStore((s) => s.openNote);
  const newNote = useStore((s) => s.newNote);
  const newFolder = useStore((s) => s.newFolder);
  const openMemory = useStore((s) => s.openMemory);
  const openGraph = useStore((s) => s.openGraph);
  const openAsk = useStore((s) => s.openAsk);
  const openDailyNote = useStore((s) => s.openDailyNote);
  const openPromoteMemory = useStore((s) => s.openPromoteMemory);
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const openSplit = useStore((s) => s.openSplit);
  const closeSplit = useStore((s) => s.closeSplit);
  const saveNow = useStore((s) => s.saveNow);
  const chooseWorkspace = useStore((s) => s.chooseWorkspace);
  const setAiSettingsOpen = useStore((s) => s.setAiSettingsOpen);
  const hasWorkspace = useStore((s) => !!s.workspace);
  const notesEnabled = useStore((s) => s.notesEnabled);
  const setNotesEnabled = useStore((s) => s.setNotesEnabled);
  const current = useStore((s) => s.current);
  const body = useStore((s) => s.body);
  const split = useStore((s) => s.split);
  const hasMemory = useStore((s) => !!s.memoryDigest);

  const visibleModes = notesEnabled && hasWorkspace ? MODES_ORDER : MODES_ORDER.filter((m) => m.id === "memory" || m.id === "commands");
  const effectiveExplicitMode = visibleModes.some((m) => m.id === explicitMode) ? explicitMode : "memory";

  const [q, setQ] = useState("");
  const [hits, setHits] = useState<(ipc.SearchHit & { score?: number })[]>([]);
  const [memories, setMemories] = useState<ipc.MemoryListing | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const parsed = parsePaletteInput(q, effectiveExplicitMode);
  const mode = visibleModes.some((m) => m.id === parsed.mode) ? parsed.mode : "memory";
  const query = parsed.query;

  const close = () => {
    setOpen(false);
    setQ("");
    setErr(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) close();
        else openPalette(notesEnabled && hasWorkspace ? "text" : "memory");
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        openPalette("commands");
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!open) return;
    if (mode === "commands") return;
    if (mode === "memory") {
      if (!hasMemory) return;
      let cancelled = false;
      ipc
        .memoryList()
        .then((l) => {
          if (!cancelled) {
            setErr(null);
            setMemories(l);
          }
        })
        .catch((e) => !cancelled && setErr(friendlyError(e)));
      return () => {
        cancelled = true;
      };
    }
    if (!hasWorkspace) return;
    let cancelled = false;
    // meaning search costs an embedding request per query, so wait a little longer before sending
    const t = setTimeout(
      () => {
        setErr(null);
        const run = mode === "text" ? ipc.searchNotes(query) : query.trim().length < 3 ? Promise.resolve([]) : ipc.semanticSearch(query, 12);
        run
          .then((h) => !cancelled && setHits(h))
          .catch((e) => {
            if (cancelled) return;
            setHits([]);
            setErr(friendlyError(e));
          });
      },
      mode === "text" ? 120 : 450,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, open, hasWorkspace, hasMemory, mode]);

  const actions: PaletteAction[] = [
    ...(notesEnabled && hasWorkspace
      ? [
          {
            id: "daily-note",
            section: "Notes",
            label: "Open today's daily note",
            shortcut: "Ctrl+D",
            keywords: "journal log today",
            run: () => {
              close();
              void openDailyNote();
            },
          },
          {
            id: "ask-notes",
            section: "Notes",
            label: "Ask your notes…",
            shortcut: "Ctrl+Shift+A",
            keywords: "ai qa question search citations",
            run: () => {
              close();
              void openAsk();
            },
          },
          {
            id: "new-note",
            section: "Notes",
            label: "New note…",
            keywords: "create markdown file",
            run: async () => {
              close();
              const name = await askText({ title: "New note", placeholder: "Note name" });
              if (name) await newNote("", name);
            },
          },
          {
            id: "new-folder",
            section: "Notes",
            label: "New folder…",
            keywords: "create directory",
            run: async () => {
              close();
              const name = await askText({ title: "New folder", placeholder: "Folder name" });
              if (name) await newFolder(name);
            },
          },
        ]
      : []),
    ...(hasMemory
      ? [
          {
            id: "open-memory",
            section: "Memory",
            label: "Open Agent memory",
            shortcut: "Ctrl+Shift+M",
            keywords: "inbox proposals vault",
            run: () => {
              close();
              void openMemory();
            },
          },
          {
            id: "open-skills",
            section: "Memory",
            label: "Open Skills bank",
            keywords: "skills agents playbooks library mcp",
            run: () => {
              close();
              void openMemory("skills");
            },
          },
          {
            id: "open-decisions",
            section: "Memory",
            label: "Open Decisions",
            keywords: "decision adr choice rationale",
            run: () => {
              close();
              void openMemory("decisions");
            },
          },
          {
            id: "open-growth",
            section: "Memory",
            label: "Open Growth & ambient nudges",
            keywords: "coach strengths blind spots simulator",
            run: () => {
              close();
              void openMemory("growth");
            },
          },
        ]
      : []),
    ...(notesEnabled && hasWorkspace
      ? [
          {
            id: "open-graph",
            section: "Workspace",
            label: "Open link graph",
            keywords: "backlinks connections",
            run: () => {
              close();
              void openGraph();
            },
          },
        ]
      : []),
    {
      id: "toggle-sidebar",
      section: "View",
      label: "Toggle sidebar",
      shortcut: "Ctrl+\\",
      keywords: "hide show navigation tree",
      run: () => {
        close();
        toggleSidebar();
      },
    },
    ...(current
      ? [
          {
            id: "toggle-split",
            section: "View",
            label: split ? "Close split view" : "Open current note in split view",
            keywords: "side by side pane",
            run: () => {
              close();
              if (split) closeSplit();
              else openSplit(current);
            },
          },
          {
            id: "save-note",
            section: "Notes",
            label: "Save note now",
            shortcut: "Ctrl+S",
            keywords: "write flush",
            run: () => {
              close();
              void saveNow();
            },
          },
          ...(hasMemory
            ? [
                {
                  id: "promote-memory",
                  section: "Memory",
                  label: "Save current note to Agent memory",
                  keywords: "remember lesson rule cue",
                  run: () => {
                    close();
                    openPromoteMemory(current, body.slice(0, 800));
                  },
                },
              ]
            : []),
        ]
      : []),
    {
      id: "cycle-style",
      section: "Appearance",
      label: "Cycle visual style (Editorial / Swiss / Graphite / Neural IDE / Phosphor Lab)",
      keywords: "theme skin visual editorial swiss graphite coding nerdy neural phosphor",
      run: () => {
        const cur = loadTheme();
        const style = nextStyle(cur.style);
        const next = { ...cur, style };
        applyTheme(next);
        saveTheme(next);
        const label = STYLES.find((x) => x.id === style)?.label ?? style;
        useStore.getState().pushToast("info", `Visual style set to ${label}.`);
        close();
      },
    },
    {
      id: "cycle-theme",
      section: "Appearance",
      label: "Cycle color mode (Light / Dark / System)",
      keywords: "color dark light",
      run: () => {
        const cur = loadTheme();
        const nextMode = MODES[(MODES.indexOf(cur.mode) + 1) % MODES.length];
        const next = { ...cur, mode: nextMode };
        applyTheme(next);
        saveTheme(next);
        useStore.getState().pushToast("info", `Theme set to ${nextMode}.`);
        close();
      },
    },
    {
      id: "toggle-notes",
      section: "Workspace",
      label: notesEnabled ? "Hide Notes workspace (Vault-First mode)" : "Show Notes workspace",
      keywords: "notes folder toggle mode vault",
      run: () => {
        setNotesEnabled(!notesEnabled);
        close();
      },
    },
    ...(notesEnabled
      ? [
          {
            id: "open-workspace",
            section: "Workspace",
            label: "Open workspace folder…",
            keywords: "switch project",
            run: () => {
              close();
              void chooseWorkspace();
            },
          },
        ]
      : []),
    {
      id: "open-settings",
      section: "Workspace",
      label: "Open Settings",
      shortcut: "Ctrl+,",
      keywords: "preferences ai provider claude",
      run: () => {
        close();
        setAiSettingsOpen(true);
      },
    },
    {
      id: "welcome",
      section: "Workspace",
      label: "Show the welcome tour",
      keywords: "help getting started intro walkthrough first run onboarding",
      run: () => {
        close();
        useStore.getState().setWelcomeOpen(true);
      },
    },
  ];

  const memoryMatches =
    mode === "memory" && memories
      ? [
          ...memories.inbox.map((x) => ({ m: x.proposal, inbox: true })),
          ...memories.saved.map((m) => ({ m, inbox: false })),
        ].filter(({ m }) => matchesQuery(m, query))
      : [];

  const filteredActions = filterCommands(actions, mode === "commands" ? query : "");
  const activeMeta = MODES_ORDER.find((m) => m.id === mode) ?? MODES_ORDER[0];

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/30" onClick={close}>
      <Command
        shouldFilter={false}
        className="w-[600px] max-w-[94vw] rounded-xl shadow-2xl overflow-hidden border"
        style={{ background: "var(--bg)", borderColor: "var(--border)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b pr-2" style={{ borderColor: "var(--border)" }}>
          <Command.Input
            autoFocus
            value={q}
            onValueChange={setQ}
            onKeyDown={(e) => {
              if (e.key === "Tab") {
                e.preventDefault();
                const i = visibleModes.findIndex((m) => m.id === mode);
                const dir = e.shiftKey ? -1 : 1;
                const next = visibleModes[(i + dir + visibleModes.length) % visibleModes.length].id;
                setExplicitMode(next);
                setQ("");
                setHits([]);
                setErr(null);
              }
            }}
            placeholder={activeMeta.hint}
            className="flex-1 px-4 py-3 bg-transparent outline-none text-sm"
          />
          <div className="flex items-center gap-0.5 shrink-0">
            {visibleModes.map((m) => (
              <button
                key={m.id}
                type="button"
                className="px-2 py-1 rounded text-xs"
                style={{
                  background: mode === m.id ? "var(--bg-hover)" : undefined,
                  fontWeight: mode === m.id ? 600 : 400,
                  color: mode === m.id ? "var(--fg)" : "var(--fg-dim)",
                }}
                onClick={() => {
                  setExplicitMode(m.id);
                  if (q.startsWith(">") || q.startsWith("@") || q.startsWith("?")) setQ("");
                  setHits([]);
                  setErr(null);
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <Command.List className="max-h-80 overflow-y-auto p-1.5">
          {(mode === "text" || mode === "meaning") &&
            hits.map((h) => (
              <Command.Item
                key={h.path}
                value={h.path}
                onSelect={() => {
                  void openNote(h.path);
                  close();
                }}
                className="px-3 py-2 rounded cursor-pointer text-sm data-[selected=true]:bg-[var(--bg-hover)]"
              >
                <div className="flex gap-2">
                  <span className="flex-1 truncate">{h.path.replace(/\.md$/, "")}</span>
                  {h.score !== undefined && <span className="text-xs" style={{ color: "var(--fg-dim)" }}>{scorePct(h.score)}</span>}
                </div>
                {h.snippet && <div className="truncate text-xs" style={{ color: "var(--fg-dim)" }}>{h.snippet}</div>}
              </Command.Item>
            ))}

          {mode === "memory" &&
            memoryMatches.slice(0, 30).map(({ m, inbox }) => (
              <Command.Item
                key={`${inbox ? "i" : "s"}:${m.slug}`}
                value={`${inbox ? "i" : "s"}:${m.slug}`}
                onSelect={() => {
                  void openMemory(inbox ? "inbox" : "all", m.slug);
                  close();
                }}
                className="px-3 py-2 rounded cursor-pointer text-sm data-[selected=true]:bg-[var(--bg-hover)]"
              >
                <div className="flex items-center gap-2">
                  <span className="flex-1 truncate font-medium">{memoryTitle(m)}</span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
                    {inbox ? "inbox" : TYPE_LABELS[m.mtype] ?? m.mtype}
                  </span>
                </div>
                {m.cue ? (
                  <div className="truncate text-xs" style={{ color: "var(--fg-dim)" }}>Cue: {m.cue}</div>
                ) : (
                  <div className="truncate text-xs" style={{ color: "var(--fg-dim)" }}>{m.name}</div>
                )}
              </Command.Item>
            ))}

          {mode === "commands" &&
            filteredActions.map((a) => (
              <Command.Item
                key={a.id}
                value={a.id}
                onSelect={() => void a.run()}
                className="flex items-center gap-2 px-3 py-2 rounded cursor-pointer text-sm data-[selected=true]:bg-[var(--bg-hover)]"
              >
                <span className="text-[11px] uppercase tracking-wide w-20 shrink-0" style={{ color: "var(--fg-dim)" }}>{a.section}</span>
                <span className="flex-1 truncate">{a.label}</span>
                {a.shortcut && <kbd className="text-[11px] font-sans" style={{ color: "var(--fg-dim)" }}>{a.shortcut}</kbd>}
              </Command.Item>
            ))}

          {mode === "text" && !query && actions.length > 0 && (
            <div className="mt-1 pt-1 border-t" style={{ borderColor: "var(--border)" }}>
              <div className="px-3 py-1 text-[10px] uppercase tracking-wide" style={{ color: "var(--fg-dim)" }}>Quick actions</div>
              {actions.slice(0, 5).map((a) => (
                <Command.Item
                  key={a.id}
                  value={`qa:${a.id}`}
                  onSelect={() => void a.run()}
                  className="flex items-center gap-2 px-3 py-1.5 rounded cursor-pointer text-sm data-[selected=true]:bg-[var(--bg-hover)]"
                >
                  <span className="flex-1 truncate">{a.label}</span>
                  {a.shortcut && <kbd className="text-[11px] font-sans" style={{ color: "var(--fg-dim)" }}>{a.shortcut}</kbd>}
                </Command.Item>
              ))}
            </div>
          )}

          {err && <div className="px-3 py-2 text-sm text-[var(--danger)]">{err}</div>}
          {!err && mode === "memory" && !hasMemory && (
            <div className="px-3 py-2 text-sm" style={{ color: "var(--fg-dim)" }}>No memory vault configured yet.</div>
          )}
          {!err && mode === "memory" && hasMemory && memories && memoryMatches.length === 0 && (
            <div className="px-3 py-2 text-sm" style={{ color: "var(--fg-dim)" }}>No matching memories</div>
          )}
          {!err && mode === "commands" && filteredActions.length === 0 && (
            <div className="px-3 py-2 text-sm" style={{ color: "var(--fg-dim)" }}>No matching commands</div>
          )}
          {!err && (mode === "text" || mode === "meaning") && query && hits.length === 0 && (
            <div className="px-3 py-2 text-sm" style={{ color: "var(--fg-dim)" }}>
              {mode === "meaning" && query.trim().length < 3 ? "Keep typing…" : "No results"}
            </div>
          )}
        </Command.List>

        <div className="flex items-center gap-3 px-3 py-1.5 border-t text-[11px]" style={{ borderColor: "var(--border)", background: "var(--bg-side)", color: "var(--fg-dim)" }}>
          <span><code>Tab</code> switch mode</span>
          <span><code>&gt;</code> commands</span>
          <span><code>@</code> memories</span>
          <span><code>?</code> meaning</span>
        </div>
      </Command>
    </div>
  );
}
