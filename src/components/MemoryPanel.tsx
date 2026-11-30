import { useCallback, useEffect, useRef, useState } from "react";
import * as ipc from "../lib/ipc";
import { askConfirm } from "../lib/dialogs";
import { friendlyError } from "../lib/errors";
import { TYPES, TYPE_LABELS, formatOrigin, groupByType, joinScope, matchesQuery, memoryTitle, parseTags, projectNames, shareLabel, splitScope, toEdit, type ScopeKind } from "../lib/memory";
import { NUDGE_OPTIONS, parseGlobs, type NudgeMode } from "../lib/growth";
import { useStore, type MemoryTab } from "../store";
import { Icon, IconButton } from "./icons";
import { ActivityView } from "./ActivityView";
import { BriefingPreview } from "./BriefingPreview";
import { HubView } from "./HubView";
import { MemoryForm } from "./MemoryForm";
import { ProjectsView } from "./ProjectsView";
import { GrowthView } from "./GrowthView";
import { HealthView } from "./HealthView";
import { SkillsView } from "./SkillsView";
import { kindSingular } from "../lib/skills";

const dim = { color: "var(--fg-dim)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent text-sm";
const border = { borderColor: "var(--border)" } as const;
const primary = "px-3 py-1 rounded text-on-accent text-sm";
const secondary = "px-3 py-1 rounded border text-sm";

type Toast = { text: string; undo?: () => Promise<void> };

/** The parts of a scope as a picker: everywhere, one project (known names offered) or one area. */
function ScopePicker({ value, onChange, projects }: { value: string; onChange: (s: string) => void; projects: string[] }) {
  const { kind, name } = splitScope(value);
  return (
    <div className="flex gap-1">
      <select className={field + " !w-auto"} style={border} aria-label="Applies to" value={kind} onChange={(e) => onChange(joinScope(e.target.value as ScopeKind, name))}>
        <option value="global">Everywhere</option>
        <option value="project">One project</option>
        <option value="domain">One area (e.g. typescript)</option>
      </select>
      {kind !== "global" && (
        <>
          <input
            className={field}
            style={border}
            aria-label={kind === "project" ? "Project name" : "Area"}
            placeholder={kind === "project" ? "project folder name" : "area"}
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

/** One memory or proposal: a readable summary row (with quick decisions for proposals) that expands into an editor. */
function Card({ m, inbox, existing, open, projects, libraryItems, hubItems, onToggle, onOpenSkill, onOpenHub, onDone, onError, selected, onSelect }: {
  m: ipc.Memory;
  inbox: boolean;
  /** Inbox only: ticked for a batch approve/reject */
  selected?: boolean;
  onSelect?: (checked: boolean) => void;
  existing?: ipc.Memory | null;
  open: boolean;
  projects: string[];
  libraryItems: ipc.LibraryItem[];
  hubItems: ipc.HubResource[];
  onToggle: () => void;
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
  const panelId = `mem-${inbox ? "i" : "s"}-${m.slug}`;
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
    <div className="ui-card mb-2.5" style={{ borderLeft: m.surface === "always" ? "3px solid var(--accent)" : undefined }}>
      <div className="flex items-start gap-2 px-3 py-2">
        {onSelect && (
          <input
            type="checkbox"
            className="mt-1.5 shrink-0"
            checked={!!selected}
            onChange={(e) => onSelect(e.target.checked)}
            aria-label={`Select ${title}`}
          />
        )}
        <button type="button" className="flex-1 min-w-0 text-left" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
          <span className="flex items-center gap-2 flex-wrap">
            <span className="font-medium">{title}</span>
            {m.surface === "always" && <span className="text-xs px-1.5 rounded text-on-accent" style={{ background: "var(--accent)" }}>watch-out</span>}
            {inbox && m.updates && <span className="text-xs px-1.5 rounded" style={{ background: "var(--bg-hover)" }}>replaces saved</span>}
            {m.origin && (
              <span className="text-[11px] px-1.5 py-0.5 rounded border" style={{ ...border, color: "var(--fg-dim)" }}>
                via {formatOrigin(m.origin)}
              </span>
            )}
            {skillLinks.map((lk) => {
              const targetName = lk.slice(lk.indexOf(":") + 1);
              const openTarget = () => (lk.startsWith("hub:") ? onOpenHub(targetName) : onOpenSkill(targetName));
              return (
                <span
                  key={lk}
                  role="link"
                  tabIndex={0}
                  className="text-[11px] px-1.5 py-0.5 rounded font-mono cursor-pointer hover:underline"
                  style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    openTarget();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      openTarget();
                    }
                  }}
                >
                  {lk}
                </span>
              );
            })}
          </span>
          <span className="block text-xs mt-0.5" style={dim}>
            {TYPE_LABELS[m.mtype] ?? m.mtype} · {shareLabel(m.share)}
            {m.trigger ? ` · when ${m.trigger}` : ""} · <span className="font-mono">{m.name}</span>
          </span>
        </button>
        {inbox && !open && (
          <div className="flex gap-1 shrink-0">
            <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={() => approve(false)} aria-label={`Approve ${title}`}>Approve</button>
            <button type="button" className="px-2 py-1 text-sm rounded" style={{ color: "var(--danger)" }} disabled={busy} onClick={reject} aria-label={`Reject ${title}`}>Reject</button>
          </div>
        )}
      </div>
      {open && (
        <div id={panelId} className="px-3 pb-3 text-sm">
          {existing && (
            <div className="mb-2 p-2 rounded text-xs" style={{ background: "var(--bg-side)", border: "1px solid var(--border)" }}>
              <div className="font-medium mb-1">Currently saved</div>
              <div style={dim}>{existing.description}</div>
              <div className="whitespace-pre-wrap mt-1">{existing.body}</div>
            </div>
          )}
          <label className="block text-xs mb-1" style={dim}>Description
            <input className={field} style={border} value={f.description} onChange={(e) => set({ description: e.target.value })} />
          </label>
          <label className="block text-xs mt-2 mb-1" style={dim}>Details
            <textarea className={field} style={border} rows={5} value={f.body} onChange={(e) => set({ body: e.target.value })} />
          </label>
          {(f.type === "lesson" || f.trigger) && (
            <label className="block text-xs mt-2" style={dim}>When does this apply? (trigger)
              <input className={field} style={border} placeholder="e.g. when editing TypeScript" value={f.trigger} onChange={(e) => set({ trigger: e.target.value })} />
            </label>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
            <label className="text-xs" style={dim}>Type
              <select className={field} style={border} value={f.type} onChange={(e) => set({ type: e.target.value, ...(e.target.value === "profile" || e.target.value === "growth" ? { share: "local-only" } : {}) })}>
                {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
              </select>
            </label>
            <label className="text-xs" style={dim}>Shown to agents
              <select className={field} style={border} value={f.share} onChange={(e) => set({ share: e.target.value })}>
                <option value="any">Any agent (cloud or local)</option>
                <option value="local-only">Local models only</option>
                <option value="never">Never (kept for me)</option>
              </select>
            </label>
            <label className="text-xs" style={dim}>Attention
              <select className={field} style={border} value={f.surface} onChange={(e) => set({ surface: e.target.value })}>
                <option value="always">Always flag changes (watch-out)</option>
                <option value="digest">Include in the periodic review</option>
                <option value="silent">Silent</option>
              </select>
            </label>
            <label className="text-xs" style={dim}>Confidence
              <select className={field} style={border} value={f.confidence} onChange={(e) => set({ confidence: e.target.value })}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
            <div className="text-xs" style={dim}>
              <div className="mb-0.5">Applies to</div>
              <ScopePicker value={f.scope} onChange={(scope) => set({ scope })} projects={projects} />
            </div>
            <label className="text-xs" style={dim}>Expires (optional)
              <span className="flex gap-1 items-center">
                <input type="date" className={field} style={border} value={f.expires} onChange={(e) => set({ expires: e.target.value })} />
                {f.expires && <button type="button" className="text-xs px-1 underline" onClick={() => set({ expires: "" })}>never</button>}
              </span>
            </label>
          </div>
          <label className="block text-xs mt-2 mb-1" style={dim}>Tags (comma separated)
            <input className={field} style={border} value={f.tagText} onChange={(e) => set({ tagText: e.target.value })} />
          </label>
          <details className="mt-2 rounded border" style={border}>
            <summary className="px-2 py-1 text-xs cursor-pointer select-none" style={dim}>
              Ambient nudge{f.nudge ? ` (${f.nudge})` : ""}
            </summary>
            <div className="px-2 pb-2 pt-1 text-xs">
              <label className="block mb-1.5" style={dim}>Delivery style
                <select className={field + " mt-0.5"} style={border} value={f.nudge ?? ""} onChange={(e) => set({ nudge: e.target.value as NudgeMode })}>
                  {NUDGE_OPTIONS.map((o) => <option key={o.value || "off"} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="block mb-1.5" style={dim}>Neutral 1-line cue (required for personal notes)
                <input className={field + " mt-0.5"} style={border} placeholder="Short operational hint" value={f.cue ?? ""} onChange={(e) => set({ cue: e.target.value })} />
              </label>
              <label className="block" style={dim}>File globs or commands (comma separated)
                <input className={field + " mt-0.5"} style={border} placeholder="*.tsx, *.css, git-commit" value={f.globText} onChange={(e) => set({ globText: e.target.value })} />
              </label>
            </div>
          </details>
          <div className="text-xs mt-2" style={dim}>
            {m.source || "unknown source"}{m.origin ? ` via ${formatOrigin(m.origin)}` : ""} · created {m.created || "?"} · last confirmed {m.last_confirmed || "never"}
          </div>
          {!inbox && (skillLinks.length > 0 || availableToLink.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2 text-xs">
              <span style={dim}>Linked skills &amp; hub tools:</span>
              {skillLinks.map((lk) => {
                const targetName = lk.slice(lk.indexOf(":") + 1);
                return (
                  <span
                    key={lk}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border"
                    style={{ ...border, background: "var(--bg-side)" }}
                  >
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
                      title={`Unlink ${lk}`}
                      className="min-w-6 min-h-6 inline-flex items-center justify-center p-0.5 rounded opacity-60 hover:opacity-100 focus-visible:opacity-100"
                      disabled={busy}
                      onClick={() => act(() => ipc.memoryUnlinkArtifact(m.slug, lk), { text: `Unlinked ${lk}.` })}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </span>
                );
              })}
              {availableToLink.length > 0 && (
                <select
                  className="bg-transparent border rounded px-1.5 py-0.5 text-xs"
                  style={border}
                  aria-label="Link skill, agent, or hub tool"
                  value=""
                  disabled={busy}
                  onChange={(e) => {
                    const target = e.target.value;
                    if (!target) return;
                    void act(() => ipc.memoryLinkArtifact(m.slug, target, false), { text: `Linked ${target}.` });
                  }}
                >
                  <option value="">+ Link skill or hub tool…</option>
                  {availableToLink.map((x) => (
                    <option key={x.val} value={x.val}>{x.val} — {x.desc}</option>
                  ))}
                </select>
              )}
            </div>
          )}
          <div className="flex gap-2 mt-3">
            {inbox ? (
              <>
                <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={() => approve(true)}>Approve</button>
                <button type="button" className={secondary} style={border} disabled={busy} onClick={() => act(save, { text: "Edits saved. It is still waiting for approval." })}>Save edits</button>
                <button type="button" className="px-3 py-1 text-sm ml-auto" style={{ color: "var(--danger)" }} disabled={busy} onClick={reject}>Reject</button>
              </>
            ) : (
              <>
                <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={() => act(save, { text: "Saved." })}>Save</button>
                <button type="button" className={secondary} style={border} disabled={busy} onClick={() => act(() => ipc.memoryConfirm(m.slug), { text: `Marked "${title}" as still true.` })}>Still true</button>
                <button
                  type="button"
                  className="px-3 py-1 text-sm ml-auto"
                  style={{ color: "var(--danger)" }}
                  disabled={busy}
                  onClick={async () => {
                    if (await askConfirm({ title: `Forget "${title}"?`, message: "It moves to the vault's _trash folder, so it can be recovered.", confirmLabel: "Forget", danger: true })) await act(() => ipc.memoryForget(m.slug), { text: `Forgot "${title}" (kept in the vault's _trash folder).` });
                  }}
                >
                  Forget
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Full-canvas workspace view for reviewing agent proposals, changes, and growth coaching. */
export function MemoryPanel({ onClose }: { onClose: () => void }) {
  const refreshMemory = useStore((s) => s.refreshMemory);
  const current = useStore((s) => s.current);
  const notesEnabled = useStore((s) => s.notesEnabled);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const memoryTab = useStore((s) => s.memoryTab);
  const setMemoryTab = useStore((s) => s.setMemoryTab);
  const focusSlug = useStore((s) => s.memoryFocusSlug);

  const [listing, setListing] = useState<ipc.MemoryListing | null>(null);
  const [digest, setDigest] = useState<ipc.MemoryDigest | null>(null);
  const [healthData, setHealthData] = useState<ipc.MemoryHealth | null>(null);
  const [libraryItems, setLibraryItems] = useState<ipc.LibraryItem[]>([]);
  const [hubItems, setHubItems] = useState<ipc.HubResource[]>([]);
  const [focusSkill, setFocusSkill] = useState<string | null>(null);
  const [focusHub, setFocusHub] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [openKeyState, setOpenKeyState] = useState<{ forFocus: string | null; key: string | null } | null>(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [creatingDecision, setCreatingDecision] = useState(false);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [inboxSel, setInboxSel] = useState<Record<string, boolean>>({});
  const [inboxBusy, setInboxBusy] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      const [l, d, lib, h, hub] = await Promise.all([
        ipc.memoryList(),
        ipc.memoryDigest(),
        ipc.vaultLibraryList().catch(() => [] as ipc.LibraryItem[]),
        ipc.memoryHealth().catch(() => null),
        ipc.hubList().catch(() => [] as ipc.HubResource[]),
      ]);
      setListing(l);
      setDigest(d);
      setLibraryItems(lib);
      setHealthData(h);
      setHubItems(hub);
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
    ])
      .then(([l, d, lib, h, hub]) => {
        if (!live) return;
        setListing(l);
        setDigest(d);
        setLibraryItems(lib);
        setHealthData(h);
        setHubItems(hub);
      })
      .catch((e) => live && setErr(friendlyError(e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const showToast = (t?: Toast) => {
    window.clearTimeout(toastTimer.current);
    setToast(t ?? null);
    if (t) toastTimer.current = window.setTimeout(() => setToast(null), 10000);
  };

  const defaultTab: MemoryTab = listing
    ? listing.inbox.length > 0
      ? "inbox"
      : digest && digest.new.length + digest.updated.length > 0
        ? "changes"
        : "all"
    : "inbox";
  const tab: MemoryTab = memoryTab ?? defaultTab;
  const openKey =
    openKeyState && openKeyState.forFocus === focusSlug
      ? openKeyState.key
      : focusSlug
        ? `${tab === "inbox" ? "i" : "s"}:${focusSlug}`
        : null;
  const setOpenKey = (key: string | null) => setOpenKeyState({ forFocus: focusSlug, key });

  const changed = digest ? [...digest.new, ...digest.updated] : [];
  const projects = listing ? projectNames(listing.saved) : [];
  const tabBtn = (id: MemoryTab, label: string, n?: number) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      className="px-3 py-1 rounded text-sm"
      style={{ background: tab === id ? "var(--bg-hover)" : "transparent", fontWeight: tab === id ? 600 : 400 }}
      onClick={() => {
        setMemoryTab(id);
        setFocusSkill(null);
        setOpenKeyState({ forFocus: null, key: null });
      }}
    >
      {label}{n ? ` (${n})` : ""}
    </button>
  );
  const inboxSlugs = listing ? listing.inbox.map((i) => i.proposal.slug) : [];
  const selectedSlugs = inboxSlugs.filter((s) => inboxSel[s]);
  const runInboxBulk = async (action: "approve" | "reject") => {
    if (!listing || selectedSlugs.length === 0) return;
    const picked = listing.inbox.filter((i) => inboxSel[i.proposal.slug]);
    const replacing = picked.filter((i) => i.existing).length;
    if (action === "approve" && replacing > 0) {
      const ok = await askConfirm({
        title: `Approve ${picked.length} proposals?`,
        message: `${replacing} of them replace a memory you already saved. The saved versions are kept, so Undo brings them back.`,
        confirmLabel: "Approve all",
      });
      if (!ok) return;
    }
    setInboxBusy(true);
    setErr("");
    try {
      const res = await ipc.memoryBulk(action, selectedSlugs);
      setInboxSel({});
      if (res.failed.length > 0) {
        setErr(`${res.failed.length} could not be ${action}d: ${res.failed.map((f) => `${f.slug} (${f.reason})`).join("; ")}`);
      }
      const n = res.done.length;
      if (n > 0) {
        const undoAction = action === "approve" ? "unapprove" : "unreject";
        showToast({
          text: action === "approve" ? `Approved ${n} ${n === 1 ? "memory" : "memories"}. Agents can use them now.` : `Rejected ${n} ${n === 1 ? "proposal" : "proposals"}.`,
          undo: async () => {
            await ipc.memoryBulk(undoAction, res.done);
          },
        });
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setInboxBusy(false);
      void load();
    }
  };

  const card = (m: ipc.Memory, inbox: boolean, existing?: ipc.Memory | null) => {
    const key = `${inbox ? "i" : "s"}:${m.slug}`;
    return (
      <Card
        selected={inbox ? !!inboxSel[m.slug] : undefined}
        onSelect={inbox ? (checked) => setInboxSel((s) => ({ ...s, [m.slug]: checked })) : undefined}
        key={key + m.last_confirmed + m.body.length + m.linked.join(",")}
        m={m}
        inbox={inbox}
        existing={existing}
        projects={projects}
        libraryItems={libraryItems}
        hubItems={hubItems}
        open={openKey === key}
        onToggle={() => setOpenKey(openKey === key ? null : key)}
        onOpenSkill={(name) => {
          setFocusSkill(name);
          setMemoryTab("skills");
          setOpenKeyState({ forFocus: null, key: null });
        }}
        onOpenHub={(slug) => {
          setFocusHub(slug);
          setMemoryTab("hub");
          setOpenKeyState({ forFocus: null, key: null });
        }}
        onDone={(t) => { setErr(""); setOpenKey(null); showToast(t); void load(); }}
        onError={(e) => { setErr(e); void load(); }}
      />
    );
  };

  const decisions = listing ? listing.saved.filter((m) => m.mtype === "decision") : [];

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 md:px-8 md:py-8">
      <div className="flex flex-wrap items-center gap-3 mb-4 pb-3 border-b" style={border}>
        {!sidebarOpen && !notesEnabled && (
          <IconButton icon="panelLeft" size={16} label="Show sidebar (Ctrl+\)" onClick={toggleSidebar} />
        )}
        <div>
          <h1 className="text-2xl font-bold">Memory &amp; Skills Hub</h1>
          <p className="text-xs mt-0.5" style={dim}>
            Central decisions, preferences, lessons, and reusable skills shared across all your AIs over MCP.
          </p>
        </div>
        <div className="flex-1" />
        {listing && (
          <button
            type="button"
            className={secondary + " inline-flex items-center gap-1.5"}
            style={{
              ...border,
              background: previewOpen ? "var(--accent-soft)" : undefined,
              color: previewOpen ? "var(--accent)" : undefined,
            }}
            onClick={() => setPreviewOpen((v) => !v)}
          >
            Preview briefing
          </button>
        )}
        <button
          type="button"
          className={secondary + " inline-flex items-center gap-1.5"}
          style={border}
          onClick={() => useStore.getState().openSettings("memory")}
        >
          <Icon name="settings" size={13} />
          Setup &amp; hooks
        </button>
        {notesEnabled && current && (
          <button
            type="button"
            className={secondary + " inline-flex items-center gap-1.5"}
            style={border}
            onClick={onClose}
          >
            Back to note
          </button>
        )}
      </div>
      {err && <div role="alert" className="mb-3 p-2.5 rounded text-sm error-box">{err}</div>}
      {!listing ? (
        <div className="text-sm" style={dim}>
          {err ? (
            <div className="mt-2">
              <button type="button" className={primary} style={{ background: "var(--accent)" }} onClick={() => useStore.getState().openSettings("memory")}>
                Set it up in Settings
              </button>
            </div>
          ) : (
            "Loading…"
          )}
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="Memory and Skills views" className="flex flex-wrap items-center gap-1 mb-4">
            <span className="text-[11px] uppercase tracking-wide mr-1" style={dim}>Review</span>
            {tabBtn("inbox", "Inbox", listing.inbox.length)}
            {tabBtn("changes", "What changed", changed.length)}
            {tabBtn("activity", "Activity")}
            <span className="mx-2 h-4 border-l" style={border} aria-hidden="true" />
            <span className="text-[11px] uppercase tracking-wide mr-1" style={dim}>Vault</span>
            {tabBtn("decisions", "Decisions", decisions.length)}
            {tabBtn("all", "All", listing.saved.length)}
            {tabBtn("skills", "Skills")}
            {tabBtn("hub", "Hub", hubItems.length || undefined)}
            {tabBtn("projects", "Projects")}
            {tabBtn("health", "Health", healthData?.conflicts.length)}
            {tabBtn("growth", "Growth", (digest?.growth_due ? 1 : 0) + (digest?.focus_due ?? 0))}
          </div>

          {previewOpen && <BriefingPreview saved={listing.saved} onClose={() => setPreviewOpen(false)} />}

          {tab === "inbox" && (
            <>
              <p className="text-xs mb-3" style={dim}>Things agents want to remember. Nothing here is used until you approve it. Open one to edit it first.</p>
              {listing.inbox.length === 0 && <p className="text-sm" style={dim}>Nothing waiting.</p>}
              {listing.inbox.length > 1 && (
                <div className="ui-card p-2 mb-2.5 flex flex-wrap items-center gap-2 text-xs" style={{ background: "var(--bg-side)" }} role="group" aria-label="Decide on several proposals">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedSlugs.length === inboxSlugs.length}
                      ref={(el) => {
                        if (el) el.indeterminate = selectedSlugs.length > 0 && selectedSlugs.length < inboxSlugs.length;
                      }}
                      onChange={(e) => setInboxSel(e.target.checked ? Object.fromEntries(inboxSlugs.map((s) => [s, true])) : {})}
                    />
                    {selectedSlugs.length > 0 ? `${selectedSlugs.length} selected` : `Select all (${inboxSlugs.length})`}
                  </label>
                  <span className="ml-auto flex gap-1.5">
                    <button
                      type="button"
                      className={primary}
                      style={{ background: "var(--accent)" }}
                      disabled={inboxBusy || selectedSlugs.length === 0}
                      onClick={() => void runInboxBulk("approve")}
                    >
                      Approve selected
                    </button>
                    <button
                      type="button"
                      className="px-2 py-1 text-sm rounded border"
                      style={{ ...border, color: "var(--danger)" }}
                      disabled={inboxBusy || selectedSlugs.length === 0}
                      onClick={() => void runInboxBulk("reject")}
                    >
                      Reject selected
                    </button>
                  </span>
                </div>
              )}
              {listing.inbox.map((i) => card(i.proposal, true, i.existing))}
            </>
          )}

          {tab === "activity" && (
            <ActivityView
              saved={listing.saved}
              libraryItems={libraryItems}
              onOpenMemory={(slug) => {
                setFocusSkill(null);
                setMemoryTab("all");
                setQuery("");
                setOpenKeyState({ forFocus: null, key: `s:${slug}` });
              }}
              onOpenSkill={(name) => {
                setFocusSkill(name);
                setMemoryTab("skills");
                setOpenKeyState({ forFocus: null, key: null });
              }}
            />
          )}

          {tab === "changes" && digest && (
            <>
              <div className="flex items-center gap-2 text-xs mb-3" style={dim}>
                <span>
                  {digest.last_review ? `Since your last review on ${new Date(digest.last_review * 1000).toLocaleDateString()}` : "Since the vault was created"}
                  {digest.stale > 0 && ` · ${digest.stale} not confirmed in 90+ days`}
                </span>
                <label className="ml-auto">Remind me{" "}
                  <select
                    className="bg-transparent border rounded px-1"
                    style={border}
                    value={digest.digest_days}
                    onChange={async (e) => { await ipc.memorySetDigestDays(Number(e.target.value)); void load(); }}
                  >
                    <option value={1}>daily</option>
                    <option value={7}>weekly</option>
                    <option value={30}>monthly</option>
                    <option value={0}>never</option>
                  </select>
                </label>
              </div>
              {digest.always.length > 0 && (
                <div className="mb-3 p-2.5 rounded text-sm" style={{ background: "var(--bg-hover)" }}>Watch-outs changed: <strong>{digest.always.join(", ")}</strong></div>
              )}
              {changed.length === 0 && <p className="text-sm" style={dim}>No changes since your last review.</p>}
              {digest.new.length > 0 && <h2 className="text-xs font-semibold uppercase mt-2 mb-1" style={dim}>New</h2>}
              {digest.new.map((m) => card(m, false))}
              {digest.updated.length > 0 && <h2 className="text-xs font-semibold uppercase mt-2 mb-1" style={dim}>Updated</h2>}
              {digest.updated.map((m) => card(m, false))}
              {changed.length > 0 && (
                <button type="button" className={secondary + " mt-2"} style={border} onClick={async () => { await ipc.memoryMarkReviewed(); setOpenKey(null); showToast({ text: "Marked as reviewed." }); void load(); }}>
                  Mark all as reviewed
                </button>
              )}
            </>
          )}

          {tab === "health" && (
            <HealthView
              saved={listing.saved}
              onChanged={() => void load()}
              onToast={showToast}
              renderCard={(m) => card(m, false)}
            />
          )}

          {tab === "growth" && (
            <GrowthView
              saved={listing.saved}
              inbox={listing.inbox.length}
              renderCard={(m) => card(m, false)}
              editingSlug={openKey?.startsWith("s:") ? openKey.slice(2) : null}
              onToggleEdit={(slug) => setOpenKey(openKey === `s:${slug}` ? null : `s:${slug}`)}
              onChanged={() => void load()}
              onOpenMemory={(slug) => {
                setMemoryTab("all");
                setQuery("");
                setOpenKeyState({ forFocus: null, key: `s:${slug}` });
              }}
              onOpenWorkspaceNote={(relPath) => {
                void useStore.getState().openNote(relPath);
              }}
              onToast={showToast}
            />
          )}

          {tab === "decisions" && (
            <>
              <p className="text-xs mb-3" style={dim}>
                Architectural choices, UI standards, and trade-offs recorded once here instead of repeating them in CLAUDE.md or GEMINI.md files.
              </p>
              <div className="flex gap-2 mb-3">
                <input className={field} style={border} aria-label="Search decisions" placeholder="Search decisions…" value={query} onChange={(e) => setQuery(e.target.value)} />
                <button type="button" className={secondary + " shrink-0"} style={border} onClick={() => setCreatingDecision(true)}>+ New decision</button>
              </div>
              {creatingDecision && (
                <MemoryForm
                  type="decision"
                  heading="New architectural / design decision"
                  onCreated={() => { setCreatingDecision(false); void load(); }}
                  onCancel={() => setCreatingDecision(false)}
                />
              )}
              {decisions.length === 0 ? (
                <p className="text-sm" style={dim}>
                  No saved decisions yet. Add one above or ask any connected AI to remember choices you make together via MCP.
                </p>
              ) : (
                decisions.filter((m) => matchesQuery(m, query)).map((m) => card(m, false))
              )}
            </>
          )}

          {tab === "skills" && (
            <SkillsView
              savedMemories={listing.saved}
              focusName={focusSkill}
              onOpenMemory={(slug) => {
                setFocusSkill(null);
                setMemoryTab("all");
                setQuery("");
                setOpenKeyState({ forFocus: null, key: `s:${slug}` });
              }}
              onMemoriesChanged={() => void load()}
              onToast={showToast}
            />
          )}

          {tab === "hub" && (
            <HubView
              savedMemories={listing.saved}
              libraryItems={libraryItems}
              focusSlug={focusHub}
              onOpenMemory={(slug) => {
                setFocusHub(null);
                setMemoryTab("all");
                setQuery("");
                setOpenKeyState({ forFocus: null, key: `s:${slug}` });
              }}
              onOpenSkill={(name) => {
                setFocusHub(null);
                setFocusSkill(name);
                setMemoryTab("skills");
              }}
              onChanged={() => void load()}
              onToast={showToast}
            />
          )}

          {tab === "projects" && <ProjectsView saved={listing.saved} renderCard={(m) => card(m, false)} onChanged={() => void load()} />}

          {tab === "all" && (
            <>
              <div className="flex gap-2 mb-3">
                <input className={field} style={border} aria-label="Search memories" placeholder="Search memories…" value={query} onChange={(e) => setQuery(e.target.value)} />
                <button type="button" className={secondary + " shrink-0"} style={border} onClick={() => setCreating(true)}>+ New</button>
              </div>
              {creating && <MemoryForm onCreated={() => { setCreating(false); void load(); }} onCancel={() => setCreating(false)} />}
              {listing.saved.length === 0 && <p className="text-sm" style={dim}>No memories yet. Agents add them over MCP, or import from Claude Code in Settings.</p>}
              {groupByType(listing.saved.filter((m) => matchesQuery(m, query))).map((g) => (
                <div key={g.type} className="mb-3">
                  <h2 className="text-xs font-semibold uppercase mb-1" style={dim}>{g.label}</h2>
                  {g.items.map((m) => card(m, false))}
                </div>
              ))}
            </>
          )}
        </>
      )}
      <div role="status" aria-live="polite" className="sticky bottom-4">
        {toast && (
          <div className="mt-4 flex items-center gap-3 px-3 py-2 rounded-lg border text-sm shadow-lg" style={{ background: "var(--bg-side)", ...border }}>
            <span className="flex-1">{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                className="underline font-medium"
                style={{ color: "var(--accent)" }}
                onClick={async () => {
                  const undo = toast.undo!;
                  showToast();
                  try {
                    await undo();
                    showToast({ text: "Undone." });
                  } catch (e) {
                    setErr(friendlyError(e));
                  }
                  void load();
                }}
              >
                Undo
              </button>
            )}
            <IconButton icon="x" size={14} className="!p-1" label="Dismiss" onClick={() => showToast()} />
          </div>
        )}
      </div>
    </div>
  );
}
