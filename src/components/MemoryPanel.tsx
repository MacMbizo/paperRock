import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askConfirm } from "../lib/dialogs";
import { friendlyError } from "../lib/errors";
import { NUDGE_OPTIONS, parseGlobs, type NudgeMode } from "../lib/growth";
import * as ipc from "../lib/ipc";
import {
  TYPES,
  TYPE_LABELS,
  formatOrigin,
  joinScope,
  matchesQuery,
  memoryTitle,
  parseTags,
  projectNames,
  shareLabel,
  splitScope,
  toEdit,
  type ScopeKind,
} from "../lib/memory";
import { kindSingular } from "../lib/skills";
import { useDismiss } from "../lib/useDismiss";
import { useStore, type MemoryTab } from "../store";
import { ActivityView } from "./ActivityView";
import { AiContextView } from "./AiContextView";
import { GrowthView } from "./GrowthView";
import { HealthView } from "./HealthView";
import { InspectorDrawer } from "./InspectorDrawer";
import { MemoryForm } from "./MemoryForm";
import { ProjectsView } from "./ProjectsView";
import { SmartIngestModal } from "./SmartIngestModal";
import { ToolboxView } from "./ToolboxView";
import { VaultPulseView } from "./VaultPulseView";
import { Icon, IconButton } from "./icons";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2.5 py-1.5 rounded-lg border bg-transparent outline-none text-xs";

type Toast = { text: string; undo?: () => Promise<void> };

function ScopePicker({ value, onChange, projects }: { value: string; onChange: (s: string) => void; projects: string[] }) {
  const { kind, name } = splitScope(value);
  return (
    <div className="flex gap-1.5">
      <select className={field + " !w-auto"} style={border} aria-label="Applies to" value={kind} onChange={(e) => onChange(joinScope(e.target.value as ScopeKind, name))}>
        <option value="global">Everywhere</option>
        <option value="project">One project</option>
        <option value="domain">One area</option>
      </select>
      {kind !== "global" && (
        <>
          <input
            className={field}
            style={border}
            aria-label={kind === "project" ? "Project name" : "Area"}
            placeholder={kind === "project" ? "project folder" : "area"}
            list={kind === "project" ? "memory-projects" : undefined}
            value={name}
            onChange={(e) => onChange(joinScope(kind, e.target.value))}
          />
          <datalist id="memory-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist>
        </>
      )}
    </div>
  );
}

/** Editor body inside the slide-over InspectorDrawer for a saved memory or Inbox proposal. */
function MemoryInspectorBody({
  m,
  inbox,
  existing,
  projects,
  libraryItems,
  hubItems,
  onOpenSkill,
  onOpenHub,
  onDone,
  onError,
}: {
  m: ipc.Memory;
  inbox: boolean;
  existing?: ipc.Memory | null;
  projects: string[];
  libraryItems: ipc.LibraryItem[];
  hubItems: ipc.HubResource[];
  onOpenSkill: (name: string) => void;
  onOpenHub: (slug: string) => void;
  onDone: (toast?: Toast) => void;
  onError: (e: string) => void;
}) {
  const [f, setF] = useState(() => ({ ...toEdit(m, inbox), tagText: m.tags.join(", "), globText: m.file_globs.join(", ") }));
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const act = async (fn: () => Promise<void>, toast?: Toast) => {
    setBusy(true);
    try {
      await fn();
      onDone(toast);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => ipc.memoryEdit({ ...f, tags: parseTags(f.tagText), file_globs: parseGlobs(f.globText) });
  const title = memoryTitle(m);
  const approve = (withEdits: boolean) =>
    act(
      async () => {
        if (withEdits) await save();
        await ipc.memoryApprove(m.slug);
      },
      { text: `Approved "${title}". Agents can use it now.`, undo: () => ipc.memoryUnapprove(m.slug) },
    );
  const reject = () => act(() => ipc.memoryReject(m.slug), { text: `Rejected "${title}".`, undo: () => ipc.memoryUnreject(m.slug) });

  const skillLinks = m.linked.filter(
    (l) => l.startsWith("skill:") || l.startsWith("agent:") || l.startsWith("command:") || l.startsWith("hub:"),
  );
  const availableToLink = [
    ...libraryItems
      .map((item) => ({ val: `${kindSingular(item.kind)}:${item.name}`, desc: item.description }))
      .filter((x) => !m.linked.includes(x.val)),
    ...hubItems
      .map((h) => ({ val: `hub:${h.slug}`, desc: `${h.stack}: ${h.description}` }))
      .filter((x) => !m.linked.includes(x.val)),
  ];

  return (
    <div className="space-y-3">
      {existing && (
        <div className="p-3 rounded-lg border space-y-1" style={{ background: "var(--warn-bg)", borderColor: "var(--border)" }}>
          <div className="font-semibold" style={{ color: "var(--warn)" }}>Currently saved overlap</div>
          <div>{existing.description}</div>
          {existing.body && <div className="whitespace-pre-wrap" style={dim}>{existing.body}</div>}
        </div>
      )}

      <label className="block" style={dim}>
        Description
        <input className={field + " mt-1"} style={{ borderColor: "var(--border-strong)" }} value={f.description} onChange={(e) => set({ description: e.target.value })} />
      </label>

      <label className="block" style={dim}>
        Details
        <textarea className={field + " mt-1 leading-relaxed"} style={{ borderColor: "var(--border-strong)" }} rows={6} value={f.body} onChange={(e) => set({ body: e.target.value })} />
      </label>

      {(f.type === "lesson" || f.trigger) && (
        <label className="block" style={dim}>
          Trigger (when this applies)
          <input className={field + " mt-1"} style={border} value={f.trigger} onChange={(e) => set({ trigger: e.target.value })} />
        </label>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="block" style={dim}>
          Type
          <select
            className={field + " mt-1"}
            style={border}
            value={f.type}
            onChange={(e) => set({ type: e.target.value, ...(e.target.value === "profile" || e.target.value === "growth" ? { share: "local-only" } : {}) })}
          >
            {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
          </select>
        </label>
        <label className="block" style={dim}>
          Visibility
          <select className={field + " mt-1"} style={border} value={f.share} onChange={(e) => set({ share: e.target.value })}>
            <option value="any">Any agent</option>
            <option value="local-only">Local models only</option>
            <option value="never">Never (private)</option>
          </select>
        </label>
        <label className="block" style={dim}>
          Attention
          <select className={field + " mt-1"} style={border} value={f.surface} onChange={(e) => set({ surface: e.target.value })}>
            <option value="always">Always upfront (watch-out)</option>
            <option value="digest">Periodic review</option>
            <option value="silent">Silent</option>
          </select>
        </label>
        <label className="block" style={dim}>
          Confidence
          <select className={field + " mt-1"} style={border} value={f.confidence} onChange={(e) => set({ confidence: e.target.value })}>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
      </div>

      <div style={dim}>
        <div className="mb-1">Applies to</div>
        <ScopePicker value={f.scope} onChange={(scope) => set({ scope })} projects={projects} />
      </div>

      <label className="block" style={dim}>
        Tags
        <input className={field + " mt-1"} style={border} value={f.tagText} onChange={(e) => set({ tagText: e.target.value })} />
      </label>

      <details className="rounded-lg border" style={border}>
        <summary className="px-2.5 py-1.5 cursor-pointer select-none" style={dim}>
          Ambient nudge{f.nudge ? ` (${f.nudge})` : ""}
        </summary>
        <div className="px-2.5 pb-2.5 pt-1 space-y-2">
          <select className={field} style={border} value={f.nudge ?? ""} onChange={(e) => set({ nudge: e.target.value as NudgeMode })}>
            {NUDGE_OPTIONS.map((o) => <option key={o.value || "off"} value={o.value}>{o.label}</option>)}
          </select>
          <input className={field} style={border} placeholder="Neutral 1-line cue" value={f.cue ?? ""} onChange={(e) => set({ cue: e.target.value })} />
          <input className={field} style={border} placeholder="File globs (*.tsx, git-commit)" value={f.globText} onChange={(e) => set({ globText: e.target.value })} />
        </div>
      </details>

      {!inbox && (skillLinks.length > 0 || availableToLink.length > 0) && (
        <div className="space-y-1.5 pt-1">
          <div style={dim}>Linked Toolbox items</div>
          <div className="flex flex-wrap gap-1.5">
            {skillLinks.map((lk) => {
              const targetName = lk.slice(lk.indexOf(":") + 1);
              return (
                <span key={lk} className="inline-flex items-center gap-1 px-2 py-0.5 rounded border" style={{ ...border, background: "var(--bg-surface)" }}>
                  <button
                    type="button"
                    className="font-mono hover:underline"
                    style={{ color: "var(--accent)" }}
                    onClick={() => (lk.startsWith("hub:") ? onOpenHub(targetName) : onOpenSkill(targetName))}
                  >
                    {lk}
                  </button>
                  <button
                    type="button"
                    aria-label={`Unlink ${lk}`}
                    className="opacity-65 hover:opacity-100"
                    disabled={busy}
                    onClick={() => void act(() => ipc.memoryUnlinkArtifact(m.slug, lk), { text: `Unlinked ${lk}.` })}
                  >
                    <Icon name="x" size={11} />
                  </button>
                </span>
              );
            })}
          </div>
          {availableToLink.length > 0 && (
            <select
              className={field}
              style={border}
              aria-label="Link skill or hub tool"
              value=""
              disabled={busy}
              onChange={(e) => {
                const target = e.target.value;
                if (target) void act(() => ipc.memoryLinkArtifact(m.slug, target, false), { text: `Linked ${target}.` });
              }}
            >
              <option value="">+ Link capability…</option>
              {availableToLink.map((x) => <option key={x.val} value={x.val}>{x.val} — {x.desc}</option>)}
            </select>
          )}
        </div>
      )}

      <div style={dim}>
        {m.source || "unknown source"}{m.origin ? ` via ${formatOrigin(m.origin)}` : ""} · created {m.created || "?"}
      </div>

      <div className="pt-2 border-t flex flex-wrap gap-2" style={border}>
        {inbox ? (
          <>
            <button type="button" disabled={busy} className="px-3.5 py-1.5 rounded-lg font-semibold text-on-accent" style={{ background: "var(--accent)" }} onClick={() => void approve(true)}>Approve (A)</button>
            <button type="button" disabled={busy} className="px-3 py-1.5 rounded-lg border" style={border} onClick={() => void act(save, { text: "Saved edits." })}>Save edits</button>
            <button type="button" disabled={busy} className="ml-auto px-3 py-1.5 rounded-lg border" style={{ ...border, color: "var(--danger)" }} onClick={() => void reject()}>Reject (R)</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} className="px-3.5 py-1.5 rounded-lg font-semibold text-on-accent" style={{ background: "var(--accent)" }} onClick={() => void act(save, { text: "Saved." })}>Save</button>
            <button type="button" disabled={busy} className="px-3 py-1.5 rounded-lg border" style={border} onClick={() => void act(() => ipc.memoryConfirm(m.slug), { text: `Confirmed "${title}".` })}>Still true</button>
            <button
              type="button"
              disabled={busy}
              className="ml-auto px-3 py-1.5 rounded-lg border"
              style={{ ...border, color: "var(--danger)" }}
              onClick={async () => {
                if (await askConfirm({ title: `Forget "${title}"?`, message: "Moves to _trash so it can be recovered.", confirmLabel: "Forget", danger: true })) {
                  await act(() => ipc.memoryForget(m.slug), { text: `Forgot "${title}".` });
                }
              }}
            >
              Forget
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Obsidian Pro Memory & Skills Hub workspace shell. */
export function MemoryPanel({ onClose }: { onClose: () => void }) {
  const refreshMemory = useStore((s) => s.refreshMemory);
  const current = useStore((s) => s.current);
  const notesEnabled = useStore((s) => s.notesEnabled);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const memoryTab = useStore((s) => s.memoryTab);
  const setMemoryTab = useStore((s) => s.setMemoryTab);
  const focusSlug = useStore((s) => s.memoryFocusSlug);
  const openPalette = useStore((s) => s.openPalette);
  const routerSubtab = useStore((s) => s.routerSubtab);
  const setRouterSubtab = useStore((s) => s.setRouterSubtab);
  const ingestModalOpen = useStore((s) => s.ingestModalOpen);
  const setIngestModalOpen = useStore((s) => s.setIngestModalOpen);
  const createAction = useStore((s) => s.createAction);
  const setCreateAction = useStore((s) => s.setCreateAction);

  const [listing, setListing] = useState<ipc.MemoryListing | null>(null);
  const [digest, setDigest] = useState<ipc.MemoryDigest | null>(null);
  const [healthData, setHealthData] = useState<ipc.MemoryHealth | null>(null);
  const [libraryItems, setLibraryItems] = useState<ipc.LibraryItem[]>([]);
  const [hubItems, setHubItems] = useState<ipc.HubResource[]>([]);
  const [ideStatuses, setIdeStatuses] = useState<ipc.IdeClientStatus[]>([]);
  const [briefTokens, setBriefTokens] = useState<number>(0);

  const [focusSkill, setFocusSkill] = useState<string | null>(null);
  const [focusHub, setFocusHub] = useState<string | null>(null);
  const [drawerSel, setDrawerSel] = useState<{ forFocus: string | null; key: string | null } | null>(null);
  const [query, setQuery] = useState("");
  const [err, setErr] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [inboxSel, setInboxSel] = useState<Record<string, boolean>>({});
  const [inboxBusy, setInboxBusy] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useDismiss(addMenuOpen, () => setAddMenuOpen(false));
  const toastTimer = useRef<number | undefined>(undefined);

  const loadAll = useCallback(async () => {
    try {
      const [l, d, lib, h, hub, ides, brief] = await Promise.all([
        ipc.memoryList(),
        ipc.memoryDigest(),
        ipc.vaultLibraryList().catch(() => [] as ipc.LibraryItem[]),
        ipc.memoryHealth().catch(() => null),
        ipc.hubList().catch(() => [] as ipc.HubResource[]),
        ipc.ideMcpStatuses(false).catch(() => [] as ipc.IdeClientStatus[]),
        ipc.memoryBriefingPreview(undefined, undefined, false).catch(() => ""),
      ]);
      setListing(l);
      setDigest(d);
      setLibraryItems(lib);
      setHealthData(h);
      setHubItems(hub);
      setIdeStatuses(ides);
      setBriefTokens(brief ? Math.max(1, Math.ceil(brief.length / 4)) : 0);
    } catch (e) {
      setErr(friendlyError(e));
    }
    void refreshMemory();
  }, [refreshMemory]);

  useEffect(() => {
    let live = true;
    Promise.all([
      ipc.memoryList(),
      ipc.memoryDigest(),
      ipc.vaultLibraryList().catch(() => [] as ipc.LibraryItem[]),
      ipc.memoryHealth().catch(() => null),
      ipc.hubList().catch(() => [] as ipc.HubResource[]),
      ipc.ideMcpStatuses(false).catch(() => [] as ipc.IdeClientStatus[]),
      ipc.memoryBriefingPreview(undefined, undefined, false).catch(() => ""),
    ])
      .then(([l, d, lib, h, hub, ides, brief]) => {
        if (!live) return;
        setListing(l);
        setDigest(d);
        setLibraryItems(lib);
        setHealthData(h);
        setHubItems(hub);
        setIdeStatuses(ides);
        setBriefTokens(brief ? Math.max(1, Math.ceil(brief.length / 4)) : 0);
      })
      .catch((e) => live && setErr(friendlyError(e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const showToast = useCallback((t?: Toast) => {
    window.clearTimeout(toastTimer.current);
    setToast(t ?? null);
    if (t) toastTimer.current = window.setTimeout(() => setToast(null), 8000);
  }, []);

  const defaultTab: MemoryTab = listing
    ? listing.inbox.length > 0
      ? "inbox"
      : "pulse"
    : "pulse";
  const tab: MemoryTab = memoryTab ?? defaultTab;

  const openKey =
    drawerSel && drawerSel.forFocus === focusSlug
      ? drawerSel.key
      : focusSlug
        ? `${tab === "inbox" ? "i" : "s"}:${focusSlug}`
        : null;
  const setOpenKey = useCallback(
    (key: string | null) => setDrawerSel({ forFocus: focusSlug, key }),
    [focusSlug],
  );

  const changed = digest ? [...digest.new, ...digest.updated] : [];
  const projects = listing ? projectNames(listing.saved) : [];
  const decisions = useMemo(() => (listing ? listing.saved.filter((m) => m.mtype === "decision") : []), [listing]);
  const connectedIdesCount = ideStatuses.filter((c) => c.status === "current" || c.status === "stale").length;

  const visibleMemories = useMemo(() => {
    if (!listing) return [];
    const base = tab === "decisions" ? decisions : listing.saved;
    return base.filter((m) => matchesQuery(m, query));
  }, [listing, tab, decisions, query]);

  // Keyboard shortcuts for Inbox triage (J/K/A/R)
  useEffect(() => {
    if (tab !== "inbox" || !listing || listing.inbox.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? "";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      const items = listing.inbox;
      const currentSlug = openKey?.startsWith("i:") ? openKey.slice(2) : null;
      const idx = currentSlug ? items.findIndex((i) => i.proposal.slug === currentSlug) : -1;
      const key = e.key.toLowerCase();
      if (key === "j") {
        e.preventDefault();
        const next = items[Math.min(items.length - 1, idx + 1)];
        if (next) setOpenKey(`i:${next.proposal.slug}`);
      } else if (key === "k") {
        e.preventDefault();
        const prev = items[Math.max(0, idx <= 0 ? 0 : idx - 1)];
        if (prev) setOpenKey(`i:${prev.proposal.slug}`);
      } else if (key === "a" && currentSlug) {
        e.preventDefault();
        const target = items.find((i) => i.proposal.slug === currentSlug);
        if (target) {
          void ipc
            .memoryApprove(currentSlug)
            .then(() => {
              setOpenKey(null);
              showToast({
                text: `Approved "${memoryTitle(target.proposal)}".`,
                undo: () => ipc.memoryUnapprove(currentSlug),
              });
              void loadAll();
            })
            .catch((ex) => setErr(friendlyError(ex)));
        }
      } else if (key === "r" && currentSlug) {
        e.preventDefault();
        const target = items.find((i) => i.proposal.slug === currentSlug);
        if (target) {
          void ipc
            .memoryReject(currentSlug)
            .then(() => {
              setOpenKey(null);
              showToast({
                text: `Rejected "${memoryTitle(target.proposal)}".`,
                undo: () => ipc.memoryUnreject(currentSlug),
              });
              void loadAll();
            })
            .catch((ex) => setErr(friendlyError(ex)));
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, listing, openKey, setOpenKey, showToast, loadAll]);

  const inboxSlugs = listing ? listing.inbox.map((i) => i.proposal.slug) : [];
  const selectedSlugs = inboxSlugs.filter((s) => inboxSel[s]);
  const runInboxBulk = async (action: "approve" | "reject") => {
    if (!listing || selectedSlugs.length === 0) return;
    setInboxBusy(true);
    setErr("");
    try {
      const res = await ipc.memoryBulk(action, selectedSlugs);
      setInboxSel({});
      if (res.done.length > 0) {
        const undoAction = action === "approve" ? "unapprove" : "unreject";
        showToast({
          text: `${action === "approve" ? "Approved" : "Rejected"} ${res.done.length} proposal(s).`,
          undo: async () => {
            await ipc.memoryBulk(undoAction, res.done);
          },
        });
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setInboxBusy(false);
      void loadAll();
    }
  };

  // Resolve Hero KPI title & subtitle
  const [heroTitle, heroSub, heroKpi, heroKpiSub, breadcrumb] = (() => {
    const capTotal = libraryItems.length + hubItems.length;
    if (tab === "skills" || tab === "hub") {
      return [
        "Capabilities",
        "Skills, /Commands, Agents & Cached Toolkits",
        `${capTotal} Capabilities`,
        `${hubItems.length} toolkits · ${libraryItems.length} playbooks`,
        "Toolbox / Capabilities",
      ];
    }
    if (tab === "router") {
      return [
        "AI Context Inspector",
        "Live hub_plan task router & 2,500-token session budget",
        `~${briefTokens.toLocaleString()} tokens`,
        `${Math.min(100, Math.round((briefTokens / 2500) * 100))}% of 2,500-token budget`,
        `AI Context / ${routerSubtab === "simulator" ? "Task Router" : "Session Briefing"}`,
      ];
    }
    if (tab === "inbox") {
      const n = listing?.inbox.length ?? 0;
      return [
        "Inbox Triage",
        "Review agent-proposed memories before they enter active briefings",
        n > 0 ? `${n} Pending` : "All Caught Up",
        `${connectedIdesCount} IDE(s) · Auto-synced via MCP`,
        "Pulse / Inbox Triage",
      ];
    }
    if (tab === "pulse") {
      return [
        "Vault Pulse",
        "Live overview across your shared memories, capabilities & IDEs",
        `${(listing?.saved.length ?? 0) + capTotal} Total Assets`,
        `${connectedIdesCount} IDE(s) connected`,
        "Pulse / Vault Pulse",
      ];
    }
    if (tab === "decisions") {
      return [
        "Decisions",
        "Recorded architectural choices & trade-offs",
        `${decisions.length} Decisions`,
        `${listing?.saved.length ?? 0} total memories`,
        "Memory / Decisions",
      ];
    }
    if (tab === "projects") return ["Projects", "Project-scoped memory bundles & exports", `${projects.length} Projects`, "Active scopes", "Memory / Projects"];
    if (tab === "health") return ["Vault Health", "Conflicts, overlaps & stale memories", `${healthData?.conflicts.length ?? 0} Conflicts`, "Integrity checks", "Memory / Health"];
    if (tab === "growth") return ["Growth & Nudges", "Habits, coaching & ambient triggers", `${(digest?.growth_due ? 1 : 0) + (digest?.focus_due ?? 0)} Due`, "Coaching signals", "Pulse / Growth"];
    if (tab === "activity" || tab === "changes") return ["Activity & Changes", "Recent vault commits & memory changes", `${changed.length} Changed`, "Since last review", "Pulse / Activity"];
    return [
      "All Memories",
      "Curated preferences, decisions & lessons shared over MCP",
      `${listing?.saved.length ?? 0} Memories`,
      `${decisions.length} decisions · ${projects.length} projects`,
      "Memory / All Memories",
    ];
  })();

  const selectedInboxItem =
    tab === "inbox" && openKey?.startsWith("i:") && listing
      ? listing.inbox.find((i) => i.proposal.slug === openKey.slice(2)) ?? null
      : null;

  const selectedSavedMemory =
    (tab === "all" || tab === "decisions") && openKey?.startsWith("s:") && listing
      ? listing.saved.find((m) => m.slug === openKey.slice(2)) ?? null
      : null;

  const renderLegacyMemoryCard = (m: ipc.Memory) => (
    <div
      key={m.slug}
      role="button"
      tabIndex={0}
      className="ui-card mb-2 px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)] cursor-pointer text-xs"
      onClick={() => {
        setMemoryTab("all");
        setOpenKey(`s:${m.slug}`);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          setMemoryTab("all");
          setOpenKey(`s:${m.slug}`);
        }
      }}
    >
      <div className="min-w-0">
        <div className="font-semibold text-sm truncate">{memoryTitle(m)}</div>
        <div className="truncate mt-0.5" style={dim}>{m.body || TYPE_LABELS[m.mtype] || m.mtype}</div>
      </div>
      <span className="shrink-0 font-mono" style={{ color: "var(--accent)" }}>Inspect →</span>
    </div>
  );

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden">
      {/* Slim Top Utility Strip (48px) */}
      <div className="h-12 px-5 border-b flex items-center justify-between gap-3 shrink-0" style={border}>
        <div className="flex items-center gap-2.5 min-w-0 text-xs">
          {!sidebarOpen && (
            <IconButton icon="panelLeft" size={15} label="Show sidebar (Ctrl+\)" onClick={toggleSidebar} />
          )}
          <span className="truncate" style={dim}>{breadcrumb}</span>
          <button
            type="button"
            className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-md border hover:bg-[var(--bg-hover)]"
            style={{ ...border, color: "var(--fg-dim)" }}
            onClick={() => openPalette("memory")}
          >
            <Icon name="search" size={12} />
            <span>Quick Jump</span>
            <kbd className="px-1 rounded text-[11px]" style={{ background: "var(--bg-surface-2)" }}>Ctrl+K</kbd>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {listing && (
            <button
              type="button"
              title="Inspect AI Context & Token Budget"
              className="inline-flex items-center rounded-full border p-0.5 text-xs hover:opacity-90"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
              onClick={() => {
                setRouterSubtab("briefing");
                setMemoryTab("router");
              }}
            >
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5">
                <span className="w-2 h-2 rounded-full inline-block" style={{ background: "var(--mint)" }} />
                <span className="font-medium pr-num">{connectedIdesCount} IDEs</span>
              </span>
              <span
                className="font-mono pr-num px-2.5 py-0.5 rounded-full font-semibold"
                style={{ background: "var(--rail-active-bg)", color: "var(--rail-active-fg)" }}
              >
                ~{briefTokens.toLocaleString()} / 2,500 tok
              </span>
            </button>
          )}
          {notesEnabled && current && (
            <button
              type="button"
              className="px-2.5 py-1 rounded-lg border text-xs hover:bg-[var(--bg-hover)]"
              style={border}
              onClick={onClose}
            >
              Back to note
            </button>
          )}
        </div>
      </div>

      {/* Hero KPI Header with Single Primary CTA */}
      <div className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-4 shrink-0" style={border}>
        <div className="flex items-center gap-5 flex-wrap">
          <div>
            <h1 className="text-xl font-semibold tracking-tight leading-tight">{heroTitle}</h1>
            <p className="text-xs mt-0.5" style={dim}>{heroSub}</p>
          </div>
          <div className="hidden md:block h-8 w-px" style={{ background: "var(--border)" }} />
          <div>
            <div className="text-xl font-bold pr-num leading-tight">{heroKpi}</div>
            <div className="text-xs mt-0.5" style={dim}>{heroKpiSub}</div>
          </div>
        </div>

        <div ref={addMenuRef} className="relative inline-flex">
          <button
            type="button"
            className="rounded-l-lg px-3.5 py-2 text-xs font-semibold text-on-accent inline-flex items-center gap-1.5"
            style={{ background: "var(--accent)" }}
            onClick={() => setIngestModalOpen(true)}
          >
            <Icon name="plus" size={13} />
            <span>Add repo / link</span>
          </button>
          <button
            type="button"
            aria-label="More add options"
            aria-expanded={addMenuOpen}
            className="rounded-r-lg border-l px-2 py-2 text-xs text-on-accent"
            style={{ background: "var(--accent)", borderColor: "rgba(255,255,255,0.22)" }}
            onClick={() => setAddMenuOpen((v) => !v)}
          >
            <Icon name="chevronDown" size={12} />
          </button>
          {addMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1.5 w-56 rounded-lg border shadow-xl py-1 z-40 text-xs"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
            >
              <button
                type="button"
                role="menuitem"
                className="w-full text-left px-3 py-2 flex items-center justify-between hover:bg-[var(--bg-hover)]"
                onClick={() => {
                  setAddMenuOpen(false);
                  setIngestModalOpen(true);
                }}
              >
                <span>Drop repos / links / folder</span>
                <span className="font-mono" style={{ color: "var(--mint)" }}>Auto</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                onClick={() => {
                  setAddMenuOpen(false);
                  setCreateAction("skills");
                  setMemoryTab("skills");
                }}
              >
                New Vault Skill
              </button>
              <button
                type="button"
                role="menuitem"
                className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                onClick={() => {
                  setAddMenuOpen(false);
                  setCreateAction("commands");
                  setMemoryTab("skills");
                }}
              >
                New /Command
              </button>
              <button
                type="button"
                role="menuitem"
                className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                onClick={() => {
                  setAddMenuOpen(false);
                  setCreateAction("agents");
                  setMemoryTab("skills");
                }}
              >
                New Agent Persona
              </button>
              <div className="my-1 border-t" style={border} />
              <button
                type="button"
                role="menuitem"
                className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                onClick={() => {
                  setAddMenuOpen(false);
                  setCreateAction("memory");
                  if (tab !== "decisions" && tab !== "all") setMemoryTab("all");
                }}
              >
                Record Decision / Memory
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Optional compact sub-nav ONLY when Notes workspace mode is enabled (eliminates duplicate nav in Vault-first mode) */}
      {notesEnabled && listing && (
        <div role="tablist" aria-label="Memory hub views" className="px-5 py-2 border-b flex flex-wrap items-center gap-1 text-xs shrink-0" style={border}>
          {(
            [
              ["pulse", "Pulse"],
              ["inbox", `Inbox (${listing.inbox.length})`],
              ["all", `Memories (${listing.saved.length})`],
              ["decisions", `Decisions (${decisions.length})`],
              ["skills", `Toolbox (${libraryItems.length + hubItems.length})`],
              ["router", "AI Router"],
              ["projects", "Projects"],
              ["health", "Health"],
              ["growth", "Growth"],
            ] as [MemoryTab, string][]
          ).map(([id, lbl]) => {
            const active = id === "skills" ? tab === "skills" || tab === "hub" : tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className="px-2.5 py-1 rounded-md"
                style={{
                  background: active ? "var(--bg-surface-2)" : undefined,
                  color: active ? "var(--fg)" : "var(--fg-dim)",
                  fontWeight: active ? 600 : 400,
                }}
                onClick={() => {
                  setMemoryTab(id);
                  setOpenKey(null);
                }}
              >
                {lbl}
              </button>
            );
          })}
        </div>
      )}

      {err && (
        <div role="alert" className="mx-5 mt-3 p-2.5 rounded-lg text-xs error-box flex items-center justify-between">
          <span>{err}</span>
          <button type="button" className="underline" onClick={() => setErr("")}>Dismiss</button>
        </div>
      )}

      {/* Body */}
      {!listing ? (
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {err ? (
            <button
              type="button"
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-on-accent"
              style={{ background: "var(--accent)" }}
              onClick={() => useStore.getState().openSettings("memory")}
            >
              Set up Vault in Settings
            </button>
          ) : (
            <div className="ui-card p-4 space-y-3">
              <div className="h-5 w-44 rounded pr-skel" />
              <div className="h-10 rounded pr-skel" />
              <div className="h-10 rounded pr-skel" />
              <div className="h-10 rounded pr-skel" />
            </div>
          )}
        </div>
      ) : (tab === "skills" || tab === "hub") ? (
        <ToolboxView
          savedMemories={listing.saved}
          libraryItems={libraryItems}
          hubItems={hubItems}
          focusSkill={focusSkill}
          focusHub={focusHub}
          onOpenMemory={(slug) => {
            setFocusSkill(null);
            setFocusHub(null);
            setMemoryTab("all");
            setQuery("");
            setOpenKey(`s:${slug}`);
          }}
          onChanged={() => void loadAll()}
          onToast={showToast}
        />
      ) : tab === "pulse" || (tab === "inbox" && listing.inbox.length === 0) ? (
        <div className="flex-1 overflow-y-auto p-5">
          <VaultPulseView
            savedCount={listing.saved.length}
            capabilitiesCount={libraryItems.length + hubItems.length}
            inboxCount={listing.inbox.length}
            ideStatuses={ideStatuses}
            onOpenInbox={() => setMemoryTab("inbox")}
            onOpenIngest={() => setIngestModalOpen(true)}
            onOpenRouter={() => {
              setRouterSubtab("simulator");
              setMemoryTab("router");
            }}
            onOpenToolbox={() => setMemoryTab("skills")}
            onOpenSettings={() => useStore.getState().openSettings("memory")}
          />
        </div>
      ) : tab === "router" ? (
        <div className="flex-1 overflow-y-auto p-5">
          <AiContextView
            subtab={routerSubtab}
            onChangeSubtab={setRouterSubtab}
            saved={listing.saved}
            libraryItems={libraryItems}
            hubItems={hubItems}
            onJumpToolbox={(kind, key) => {
              if (kind === "hub") {
                setFocusSkill(null);
                setFocusHub(key);
              } else {
                setFocusHub(null);
                setFocusSkill(key);
              }
              setMemoryTab("skills");
            }}
            onChanged={() => void loadAll()}
            onToast={(t) => showToast(t)}
          />
        </div>
      ) : tab === "inbox" ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={dim}>
              <div className="flex items-center gap-2">
                <kbd className="font-mono px-1.5 py-0.5 rounded border" style={border}>J/K</kbd> Select
                <kbd className="font-mono px-1.5 py-0.5 rounded border" style={border}>A</kbd> Approve
                <kbd className="font-mono px-1.5 py-0.5 rounded border" style={border}>R</kbd> Reject
                <kbd className="font-mono px-1.5 py-0.5 rounded border" style={border}>Esc</kbd> Close drawer
              </div>
              {listing.inbox.length > 1 && (
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedSlugs.length === inboxSlugs.length}
                      onChange={(e) => setInboxSel(e.target.checked ? Object.fromEntries(inboxSlugs.map((s) => [s, true])) : {})}
                    />
                    <span>{selectedSlugs.length > 0 ? `${selectedSlugs.length} selected` : "Select all"}</span>
                  </label>
                  {selectedSlugs.length > 0 && (
                    <>
                      <button type="button" disabled={inboxBusy} className="px-2.5 py-1 rounded text-on-accent" style={{ background: "var(--accent)" }} onClick={() => void runInboxBulk("approve")}>
                        Approve selected
                      </button>
                      <button type="button" disabled={inboxBusy} className="px-2.5 py-1 rounded border" style={{ ...border, color: "var(--danger)" }} onClick={() => void runInboxBulk("reject")}>
                        Reject selected
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="ui-card overflow-hidden divide-y" style={border}>
              {listing.inbox.map(({ proposal: m, existing }) => {
                const title = memoryTitle(m);
                const key = `i:${m.slug}`;
                const isSel = openKey === key;
                return (
                  <div
                    key={m.slug}
                    role="button"
                    tabIndex={0}
                    className="group px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)] cursor-pointer text-xs"
                    style={{ ...border, background: isSel ? "var(--accent-soft)" : undefined }}
                    onClick={() => setOpenKey(isSel ? null : key)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setOpenKey(isSel ? null : key);
                      }
                    }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select ${title}`}
                      checked={!!inboxSel[m.slug]}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setInboxSel((s) => ({ ...s, [m.slug]: e.target.checked }))}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm truncate">{title}</span>
                        <span className="px-1.5 py-0.5 rounded" style={{ background: "var(--bg-surface-2)", color: "var(--fg-dim)" }}>
                          {TYPE_LABELS[m.mtype] ?? m.mtype}
                        </span>
                        {existing && (
                          <span className="px-1.5 py-0.5 rounded" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>
                            Possible overlap
                          </span>
                        )}
                      </div>
                      <div className="truncate mt-0.5" style={dim}>{m.body || m.description}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        className="px-2.5 py-1 rounded-lg font-medium text-on-accent"
                        style={{ background: "var(--accent)" }}
                        onClick={async (e) => {
                          e.stopPropagation();
                          try {
                            await ipc.memoryApprove(m.slug);
                            if (openKey === key) setOpenKey(null);
                            showToast({ text: `Approved "${title}".`, undo: () => ipc.memoryUnapprove(m.slug) });
                            void loadAll();
                          } catch (ex) {
                            setErr(friendlyError(ex));
                          }
                        }}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="px-2.5 py-1 rounded-lg border"
                        style={{ ...border, color: "var(--danger)" }}
                        onClick={async (e) => {
                          e.stopPropagation();
                          try {
                            await ipc.memoryReject(m.slug);
                            if (openKey === key) setOpenKey(null);
                            showToast({ text: `Rejected "${title}".`, undo: () => ipc.memoryUnreject(m.slug) });
                            void loadAll();
                          } catch (ex) {
                            setErr(friendlyError(ex));
                          }
                        }}
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <InspectorDrawer
            open={!!selectedInboxItem}
            label="Proposal Inspector"
            badge={selectedInboxItem ? TYPE_LABELS[selectedInboxItem.proposal.mtype] ?? selectedInboxItem.proposal.mtype : undefined}
            onClose={() => setOpenKey(null)}
            headerCard={
              selectedInboxItem ? (
                <div className="rounded-lg border p-3 space-y-1" style={{ borderColor: "var(--border-strong)", background: "var(--bg-surface-2)" }}>
                  <div className="font-semibold" style={{ color: "var(--mint)" }}>PROPOSED MEMORY</div>
                  <div className="text-sm font-semibold">{memoryTitle(selectedInboxItem.proposal)}</div>
                  <div style={dim}>{selectedInboxItem.proposal.origin ? `via ${formatOrigin(selectedInboxItem.proposal.origin)}` : selectedInboxItem.proposal.source}</div>
                </div>
              ) : undefined
            }
          >
            {selectedInboxItem && (
              <MemoryInspectorBody
                key={`i:${selectedInboxItem.proposal.slug}`}
                m={selectedInboxItem.proposal}
                inbox
                existing={selectedInboxItem.existing}
                projects={projects}
                libraryItems={libraryItems}
                hubItems={hubItems}
                onOpenSkill={(name) => { setFocusSkill(name); setMemoryTab("skills"); }}
                onOpenHub={(slug) => { setFocusHub(slug); setMemoryTab("skills"); }}
                onDone={(t) => { setOpenKey(null); showToast(t); void loadAll(); }}
                onError={(e) => setErr(e)}
              />
            )}
          </InspectorDrawer>
        </div>
      ) : tab === "all" || tab === "decisions" ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[14rem]">
                <input
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border bg-transparent outline-none text-xs"
                  style={{ borderColor: "var(--border-strong)" }}
                  aria-label="Search memories"
                  placeholder={tab === "decisions" ? "Search decisions…" : "Search memories…"}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <span className="absolute left-2.5 top-2 pointer-events-none" style={dim}>
                  <Icon name="search" size={13} />
                </span>
              </div>
              {query && (
                <button
                  type="button"
                  className="px-2.5 py-1.5 rounded-lg border text-xs"
                  style={{ borderColor: "var(--border-strong)", color: "var(--mint)" }}
                  onClick={() => setQuery("")}
                >
                  Clear filters
                </button>
              )}
              <button
                type="button"
                className="px-3 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)]"
                style={border}
                onClick={() => setCreateAction("memory")}
              >
                + New {tab === "decisions" ? "decision" : "memory"}
              </button>
            </div>

            {createAction === "memory" && (
              <MemoryForm
                type={tab === "decisions" ? "decision" : "preference"}
                heading={tab === "decisions" ? "New architectural / design decision" : "New saved memory"}
                onCreated={(slug) => {
                  setCreateAction(null);
                  setOpenKey(`s:${slug}`);
                  void loadAll();
                }}
                onCancel={() => setCreateAction(null)}
              />
            )}

            <div className="ui-card overflow-hidden divide-y" style={border}>
              {visibleMemories.length === 0 ? (
                <div className="p-8 text-center space-y-2 text-xs">
                  <div className="font-semibold text-sm">No matching memories</div>
                  <p style={dim}>{query ? "Clear your search filter or record a new memory." : "Record preferences or decisions to share them across your AIs."}</p>
                </div>
              ) : (
                visibleMemories.map((m) => {
                  const key = `s:${m.slug}`;
                  const isSel = openKey === key;
                  const title = memoryTitle(m);
                  return (
                    <div
                      key={m.slug}
                      role="button"
                      tabIndex={0}
                      className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] cursor-pointer text-xs"
                      style={{
                        ...border,
                        borderLeft: m.surface === "always" ? "3px solid var(--mint)" : "3px solid transparent",
                        background: isSel ? "var(--accent-soft)" : undefined,
                      }}
                      onClick={() => setOpenKey(isSel ? null : key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setOpenKey(isSel ? null : key);
                        }
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm truncate">{title}</span>
                          {m.surface === "always" && (
                            <span className="px-1.5 py-0.5 rounded shrink-0" style={{ background: "var(--mint-bg)", color: "var(--mint)" }}>
                              Upfront
                            </span>
                          )}
                        </div>
                        <div className="truncate mt-0.5" style={dim}>{m.body || m.description}</div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0" style={dim}>
                        <span>{TYPE_LABELS[m.mtype] ?? m.mtype}</span>
                        <span className="hidden sm:inline">{shareLabel(m.share)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <InspectorDrawer
            open={!!selectedSavedMemory}
            label="Memory Inspector"
            badge={selectedSavedMemory ? TYPE_LABELS[selectedSavedMemory.mtype] ?? selectedSavedMemory.mtype : undefined}
            onClose={() => setOpenKey(null)}
            headerCard={
              selectedSavedMemory ? (
                <div className="rounded-lg border p-3 space-y-1" style={{ borderColor: "var(--border-strong)", background: "var(--bg-surface-2)" }}>
                  <div className="font-semibold" style={{ color: selectedSavedMemory.surface === "always" ? "var(--mint)" : "var(--fg)" }}>
                    {selectedSavedMemory.surface === "always" ? "● ALWAYS UPFRONT" : "○ CONTEXTUAL MEMORY"}
                  </div>
                  <div className="text-sm font-semibold">{memoryTitle(selectedSavedMemory)}</div>
                  <div className="font-mono" style={dim}>{selectedSavedMemory.slug}</div>
                </div>
              ) : undefined
            }
          >
            {selectedSavedMemory && (
              <MemoryInspectorBody
                key={`s:${selectedSavedMemory.slug}:${selectedSavedMemory.last_confirmed}`}
                m={selectedSavedMemory}
                inbox={false}
                projects={projects}
                libraryItems={libraryItems}
                hubItems={hubItems}
                onOpenSkill={(name) => { setFocusSkill(name); setMemoryTab("skills"); }}
                onOpenHub={(slug) => { setFocusHub(slug); setMemoryTab("skills"); }}
                onDone={(t) => { setOpenKey(null); showToast(t); void loadAll(); }}
                onError={(e) => setErr(e)}
              />
            )}
          </InspectorDrawer>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-5">
          {tab === "activity" && (
            <ActivityView
              saved={listing.saved}
              libraryItems={libraryItems}
              onOpenMemory={(slug) => {
                setMemoryTab("all");
                setQuery("");
                setOpenKey(`s:${slug}`);
              }}
              onOpenSkill={(name) => {
                setFocusSkill(name);
                setMemoryTab("skills");
              }}
            />
          )}

          {tab === "changes" && digest && (
            <div className="max-w-4xl mx-auto space-y-3 text-xs">
              <div className="flex items-center gap-2" style={dim}>
                <span>
                  {digest.last_review ? `Since ${new Date(digest.last_review * 1000).toLocaleDateString()}` : "Since vault creation"}
                </span>
                <label className="ml-auto">
                  Remind me{" "}
                  <select
                    className="bg-transparent border rounded px-1.5 py-0.5"
                    style={border}
                    value={digest.digest_days}
                    onChange={async (e) => {
                      await ipc.memorySetDigestDays(Number(e.target.value));
                      void loadAll();
                    }}
                  >
                    <option value={1}>daily</option>
                    <option value={7}>weekly</option>
                    <option value={30}>monthly</option>
                    <option value={0}>never</option>
                  </select>
                </label>
              </div>
              {changed.length === 0 ? (
                <p style={dim}>No memory changes since your last review.</p>
              ) : (
                <>
                  {changed.map((m) => renderLegacyMemoryCard(m))}
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-lg border"
                    style={border}
                    onClick={async () => {
                      await ipc.memoryMarkReviewed();
                      showToast({ text: "Marked all changes reviewed." });
                      void loadAll();
                    }}
                  >
                    Mark all reviewed
                  </button>
                </>
              )}
            </div>
          )}

          {tab === "health" && (
            <HealthView
              saved={listing.saved}
              onChanged={() => void loadAll()}
              onToast={showToast}
              renderCard={(m) => renderLegacyMemoryCard(m)}
            />
          )}

          {tab === "growth" && (
            <GrowthView
              saved={listing.saved}
              inbox={listing.inbox.length}
              renderCard={(m) => renderLegacyMemoryCard(m)}
              editingSlug={openKey?.startsWith("s:") ? openKey.slice(2) : null}
              onToggleEdit={(slug) => setOpenKey(openKey === `s:${slug}` ? null : `s:${slug}`)}
              onChanged={() => void loadAll()}
              onOpenMemory={(slug) => {
                setMemoryTab("all");
                setOpenKey(`s:${slug}`);
              }}
              onOpenWorkspaceNote={(relPath) => {
                void useStore.getState().openNote(relPath);
              }}
              onToast={showToast}
            />
          )}

          {tab === "projects" && (
            <ProjectsView
              saved={listing.saved}
              renderCard={(m) => renderLegacyMemoryCard(m)}
              onChanged={() => void loadAll()}
            />
          )}
        </div>
      )}

      <SmartIngestModal
        open={ingestModalOpen}
        onClose={() => setIngestModalOpen(false)}
        onImported={() => void loadAll()}
        onToast={(t) => showToast(t)}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-lg border text-xs shadow-xl"
          style={{ background: "var(--bg-surface-2)", borderColor: "var(--border-strong)" }}
        >
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              className="underline font-semibold"
              style={{ color: "var(--mint)" }}
              onClick={async () => {
                const undo = toast.undo!;
                showToast();
                try {
                  await undo();
                  showToast({ text: "Undone." });
                } catch (ex) {
                  setErr(friendlyError(ex));
                }
                void loadAll();
              }}
            >
              Undo
            </button>
          )}
          <IconButton icon="x" size={13} className="!p-1" label="Dismiss" onClick={() => showToast()} />
        </div>
      )}
    </div>
  );
}
