import { useCallback, useEffect, useState } from "react";
import * as ipc from "../lib/ipc";
import { askConfirm } from "../lib/dialogs";
import { TYPES, TYPE_LABELS, groupByType, matchesQuery, parseTags, shareLabel, toEdit } from "../lib/memory";
import { useStore } from "../store";
import { MemoryForm } from "./MemoryForm";
import { ProjectsView } from "./ProjectsView";
import { GrowthView } from "./GrowthView";
import { HealthView } from "./HealthView";

const dim = { color: "var(--fg-dim)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const border = { borderColor: "var(--border)" } as const;

/** One memory or proposal: a summary line that expands into an editor. */
function Card({ m, inbox, existing, open, onToggle, onChanged, onError }: {
  m: ipc.Memory;
  inbox: boolean;
  existing?: ipc.Memory | null;
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
  onError: (e: string) => void;
}) {
  const [f, setF] = useState(() => ({ ...toEdit(m, inbox), tagText: m.tags.join(", ") }));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const act = async (fn: () => Promise<void>) => {
    try {
      await fn();
      onChanged();
    } catch (e) {
      onError(String(e));
    }
  };
  const save = () => ipc.memoryEdit({ ...f, tags: parseTags(f.tagText) });

  return (
    <div className="rounded border mb-2" style={border}>
      <button className="w-full text-left px-3 py-2 flex items-center gap-2" onClick={onToggle}>
        <span className="font-medium truncate">{m.name}</span>
        {m.surface === "always" && <span className="text-xs px-1.5 rounded" style={{ background: "var(--accent)", color: "white" }}>watch-out</span>}
        {inbox && m.updates && <span className="text-xs px-1.5 rounded" style={{ background: "var(--bg-hover)" }}>replaces saved</span>}
        <span className="text-xs ml-auto shrink-0" style={dim}>{TYPE_LABELS[m.mtype] ?? m.mtype} · {shareLabel(m.share)}</span>
      </button>
      {!open && <div className="px-3 pb-2 text-xs -mt-1" style={dim}>{m.description}</div>}
      {open && (
        <div className="px-3 pb-3 text-sm">
          {existing && (
            <div className="mb-2 p-2 rounded text-xs" style={{ background: "var(--bg-side)", border: "1px solid var(--border)" }}>
              <div className="font-medium mb-1">Currently saved</div>
              <div style={dim}>{existing.description}</div>
              <div className="whitespace-pre-wrap mt-1">{existing.body}</div>
            </div>
          )}
          <label className="block text-xs mb-1" style={dim}>Description</label>
          <input className={field} style={border} value={f.description} onChange={(e) => set({ description: e.target.value })} />
          <label className="block text-xs mt-2 mb-1" style={dim}>Details</label>
          <textarea className={field} style={border} rows={5} value={f.body} onChange={(e) => set({ body: e.target.value })} />
          {(f.type === "lesson" || f.trigger) && (
            <label className="block text-xs mt-2" style={dim}>When does this apply? (trigger)
              <input className={field} style={border} placeholder="e.g. when editing TypeScript" value={f.trigger} onChange={(e) => set({ trigger: e.target.value })} />
            </label>
          )}
          <div className="grid grid-cols-2 gap-2 mt-2">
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
            <label className="text-xs" style={dim}>Scope (global, project:name, domain:area)
              <input className={field} style={border} value={f.scope} onChange={(e) => set({ scope: e.target.value })} />
            </label>
            <label className="text-xs" style={dim}>Expires (YYYY-MM-DD, optional)
              <input className={field} style={border} value={f.expires} placeholder="never" onChange={(e) => set({ expires: e.target.value })} />
            </label>
          </div>
          <label className="block text-xs mt-2 mb-1" style={dim}>Tags (comma separated)</label>
          <input className={field} style={border} value={f.tagText} onChange={(e) => set({ tagText: e.target.value })} />
          <div className="text-xs mt-2" style={dim}>
            {m.source || "unknown source"}{m.origin ? ` via ${m.origin}` : ""} · created {m.created || "?"} · last confirmed {m.last_confirmed || "never"}
          </div>
          <div className="flex gap-2 mt-3">
            {inbox ? (
              <>
                <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={() => act(async () => { await save(); await ipc.memoryApprove(m.slug); })}>Approve</button>
                <button className="px-3 py-1 rounded border text-sm" style={border} onClick={() => act(save)}>Save edits</button>
                <button className="px-3 py-1 text-sm ml-auto" style={{ color: "var(--danger)" }} onClick={() => act(() => ipc.memoryReject(m.slug))}>Reject</button>
              </>
            ) : (
              <>
                <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={() => act(save)}>Save</button>
                <button className="px-3 py-1 rounded border text-sm" style={border} onClick={() => act(() => ipc.memoryConfirm(m.slug))}>Still true</button>
                <button
                  className="px-3 py-1 text-sm ml-auto"
                  style={{ color: "var(--danger)" }}
                  onClick={async () => {
                    if (await askConfirm({ title: `Forget "${m.name}"?`, message: "It moves to the vault's _trash folder, so it can be recovered.", confirmLabel: "Forget", danger: true })) await act(() => ipc.memoryForget(m.slug));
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

type Tab = "inbox" | "changes" | "projects" | "growth" | "health" | "all";

/** Review what agents proposed and changed, and browse everything remembered. */
export function MemoryPanel({ onClose }: { onClose: () => void }) {
  const refreshMemory = useStore((s) => s.refreshMemory);
  const [tab, setTab] = useState<Tab | null>(null);
  const [listing, setListing] = useState<ipc.MemoryListing | null>(null);
  const [digest, setDigest] = useState<ipc.MemoryDigest | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const [l, d] = await Promise.all([ipc.memoryList(), ipc.memoryDigest()]);
      setListing(l);
      setDigest(d);
      setTab((t) => t ?? (l.inbox.length > 0 ? "inbox" : d && d.new.length + d.updated.length > 0 ? "changes" : "all"));
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
    void refreshMemory();
  }, [refreshMemory]);

  useEffect(() => {
    // initial fetch from the backend on open
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const changed = digest ? [...digest.new, ...digest.updated] : [];
  const tabBtn = (id: Tab, label: string, n?: number) => (
    <button
      key={id}
      className="px-3 py-1 rounded text-sm"
      style={{ background: tab === id ? "var(--bg-hover)" : "transparent", fontWeight: tab === id ? 600 : 400 }}
      onClick={() => { setTab(id); setOpenKey(null); }}
    >
      {label}{n ? ` (${n})` : ""}
    </button>
  );
  const card = (m: ipc.Memory, inbox: boolean, existing?: ipc.Memory | null) => {
    const key = `${inbox ? "i" : "s"}:${m.slug}`;
    return <Card key={key + m.last_confirmed + m.body.length} m={m} inbox={inbox} existing={existing} open={openKey === key} onToggle={() => setOpenKey(openKey === key ? null : key)} onChanged={() => { setOpenKey(null); void load(); }} onError={setErr} />;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-12 overflow-y-auto" style={{ background: "rgba(0,0,0,0.4)" }} onMouseDown={onClose}>
      <div role="dialog" aria-label="Agent memory" className="w-[44rem] max-w-[95vw] mb-12 rounded-lg border p-4 shadow-2xl" style={{ background: "var(--bg)", ...border }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center mb-2">
          <h2 className="font-semibold text-lg">Agent memory</h2>
          <button className="ml-auto px-2" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {err && <div className="mb-2 p-2 rounded text-sm bg-red-500/15 text-[var(--danger)]">{err}</div>}
        {!listing ? (
          <div className="text-sm" style={dim}>
            {err ? "" : "Loading…"} {err && <span>The memory vault isn't set up yet.</span>}
            {err && (
              <div className="mt-2">
                <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={() => { onClose(); useStore.getState().openSettings("memory"); }}>
                  Set it up in Settings
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex gap-1 mb-3">
              {tabBtn("inbox", "Inbox", listing.inbox.length)}
              {tabBtn("changes", "What changed", changed.length)}
              {tabBtn("projects", "Projects")}
              {tabBtn("growth", "Growth", digest?.growth_due ? 1 : 0)}
              {tabBtn("health", "Health")}
              {tabBtn("all", "All memories", listing.saved.length)}
            </div>

            {tab === "inbox" && (
              <>
                <p className="text-xs mb-2" style={dim}>Things agents want to remember. Nothing here is used until you approve it. Edit anything first.</p>
                {listing.inbox.length === 0 && <p className="text-sm" style={dim}>Nothing waiting.</p>}
                {listing.inbox.map((i) => card(i.proposal, true, i.existing))}
              </>
            )}

            {tab === "changes" && digest && (
              <>
                <div className="flex items-center gap-2 text-xs mb-2" style={dim}>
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
                  <div className="mb-2 p-2 rounded text-sm" style={{ background: "var(--bg-hover)" }}>Watch-outs changed: <strong>{digest.always.join(", ")}</strong></div>
                )}
                {changed.length === 0 && <p className="text-sm" style={dim}>No changes since your last review.</p>}
                {digest.new.length > 0 && <h3 className="text-xs font-semibold uppercase mt-2 mb-1" style={dim}>New</h3>}
                {digest.new.map((m) => card(m, false))}
                {digest.updated.length > 0 && <h3 className="text-xs font-semibold uppercase mt-2 mb-1" style={dim}>Updated</h3>}
                {digest.updated.map((m) => card(m, false))}
                {changed.length > 0 && (
                  <button className="mt-2 px-3 py-1 rounded border text-sm" style={border} onClick={async () => { await ipc.memoryMarkReviewed(); setOpenKey(null); void load(); }}>
                    Mark all as reviewed
                  </button>
                )}
              </>
            )}

            {tab === "health" && <HealthView saved={listing.saved} renderCard={(m) => card(m, false)} />}

            {tab === "growth" && <GrowthView saved={listing.saved} inbox={listing.inbox.length} renderCard={(m) => card(m, false)} onChanged={() => void load()} />}

            {tab === "projects" && <ProjectsView saved={listing.saved} renderCard={(m) => card(m, false)} onChanged={() => void load()} />}

            {tab === "all" && (
              <>
                <div className="flex gap-2 mb-3">
                  <input className={field} style={border} placeholder="Search memories…" value={query} onChange={(e) => setQuery(e.target.value)} />
                  <button className="px-3 py-1 rounded border text-sm shrink-0" style={border} onClick={() => setCreating(true)}>+ New</button>
                </div>
                {creating && <MemoryForm onCreated={() => { setCreating(false); void load(); }} onCancel={() => setCreating(false)} />}
                {listing.saved.length === 0 && <p className="text-sm" style={dim}>No memories yet. Agents add them over MCP, or import from Claude Code in Settings.</p>}
                {groupByType(listing.saved.filter((m) => matchesQuery(m, query))).map((g) => (
                  <div key={g.type} className="mb-3">
                    <h3 className="text-xs font-semibold uppercase mb-1" style={dim}>{g.label}</h3>
                    {g.items.map((m) => card(m, false))}
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
