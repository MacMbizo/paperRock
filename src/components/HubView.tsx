import { useCallback, useEffect, useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { askConfirm } from "../lib/dialogs";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import {
  DEFAULT_HUB_STACKS,
  HUB_KINDS,
  hubKindLabel,
  hubStackCounts,
  matchesHubQuery,
  parseRecipeTarget,
  sortHubResources,
} from "../lib/hub";
import { memoryTitle, parseTags } from "../lib/memory";
import { kindSingular } from "../lib/skills";
import { normalizeStackName } from "../lib/toolbox";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const primary = "px-3 py-1 rounded text-on-accent text-sm";
const secondary = "px-3 py-1 rounded border text-sm";

type Toast = { text: string };

function shortRepoLabel(repo: string): string {
  return repo
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "");
}

function HubResourceCard({
  res,
  savedMemories,
  open,
  onToggle,
  onOpenMemory,
  onDone,
  onError,
}: {
  res: ipc.HubResource;
  savedMemories: ipc.Memory[];
  open: boolean;
  onToggle: () => void;
  onOpenMemory: (slug: string) => void;
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(res.name);
  const [kind, setKind] = useState<ipc.HubKind>(res.kind);
  const [stack, setStack] = useState(res.stack);
  const [stackLocked, setStackLocked] = useState(res.stack_locked);
  const [role, setRole] = useState(res.role);
  const [description, setDescription] = useState(res.description);
  const [installCmd, setInstallCmd] = useState(res.install_cmd);
  const [runCmd, setRunCmd] = useState(res.run_cmd);
  const [tagText, setTagText] = useState(res.tags.join(", "));
  const [pinned, setPinned] = useState(res.pinned);
  const [body, setBody] = useState(res.body);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const [subQuery, setSubQuery] = useState("");
  const [previewSub, setPreviewSub] = useState<{ sub: ipc.HubSubItem; content: string } | null>(null);
  const [subLoading, setSubLoading] = useState(false);
  const [copiedSub, setCopiedSub] = useState<string | null>(null);
  const [promotingSub, setPromotingSub] = useState<string | null>(null);

  const linkKey = `hub:${res.slug}`.toLowerCase();
  const linkedMems = savedMemories.filter(
    (m) =>
      m.linked.some((l) => l.toLowerCase() === linkKey) ||
      m.tags.some((t) => t.trim().toLowerCase() === res.slug.toLowerCase()),
  );
  const mcpCall = `hub_get("${res.slug}")`;

  const filteredSubs = useMemo(() => {
    const q = subQuery.trim().toLowerCase();
    if (!q) return res.subitems;
    return res.subitems.filter((s) =>
      [s.name, s.title, s.description, s.rel_path].some((f) => f.toLowerCase().includes(q)),
    );
  }, [res.subitems, subQuery]);

  const copyMcp = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(mcpCall);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const togglePinQuick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      await ipc.hubSave({ ...res, pinned: !res.pinned });
      onDone(!res.pinned ? `Pinned "${res.name}" in Hub.` : `Unpinned "${res.name}".`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const nextStack = stack.trim() || "General";
      const changedStack = nextStack !== res.stack;
      await ipc.hubSave({
        ...res,
        name,
        kind,
        stack: nextStack,
        stack_locked: stackLocked || changedStack,
        role: role.trim(),
        description,
        install_cmd: installCmd,
        run_cmd: runCmd,
        tags: parseTags(tagText),
        pinned,
        body,
      });
      onDone(`Saved "${name}".`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const sync = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!res.repo || busy) return;
    setBusy(true);
    try {
      const updated = await ipc.hubSync(res.slug);
      onDone(`Synced "${updated.name}" (${updated.subitems.length} indexed sub-items).`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await askConfirm({
      title: `Remove "${res.name}" from Engineering Hub?`,
      message: "Its manifest moves to _trash and any cached repo clone is removed.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await ipc.hubDelete(res.slug);
      onDone(`Removed "${res.name}" (manifest kept in _trash).`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const inspectSubitem = async (sub: ipc.HubSubItem) => {
    if (previewSub?.sub.name === sub.name) {
      setPreviewSub(null);
      return;
    }
    setSubLoading(true);
    try {
      const [item, content] = await ipc.hubReadSubitem(res.slug, sub.name);
      setPreviewSub({ sub: item, content });
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setSubLoading(false);
    }
  };

  const copySubMcp = async (sub: ipc.HubSubItem) => {
    try {
      await navigator.clipboard.writeText(`hub_get("${res.slug}", "${sub.name}")`);
      setCopiedSub(sub.name);
      window.setTimeout(() => setCopiedSub((cur) => (cur === sub.name ? null : cur)), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const promoteSub = async (sub: ipc.HubSubItem) => {
    if (promotingSub) return;
    setPromotingSub(sub.name);
    try {
      const created = await ipc.hubPromoteSubitem(res.slug, sub.name);
      onDone(`Promoted "${created.name}" to Vault Skills (${created.category}).`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setPromotingSub(null);
    }
  };

  return (
    <div
      className="ui-card mb-2"
      style={{ borderLeft: res.pinned ? "3px solid var(--accent)" : undefined }}
    >
      <div className="flex items-start gap-2 px-3 py-2">
        <button type="button" className="flex-1 min-w-0 text-left" aria-expanded={open} onClick={onToggle}>
          <div className="flex items-center gap-1.5 flex-wrap">
            {res.pinned && (
              <span className="text-xs font-semibold" style={{ color: "var(--accent)" }} title="Pinned">
                ★
              </span>
            )}
            <span className="font-medium text-sm">{res.name}</span>
            <span className="text-[11px] font-mono" style={dim}>({res.slug})</span>
            <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
              {hubKindLabel(res.kind)}
            </span>
            {res.role && (
              <span className="text-[11px] px-1.5 py-0.5 rounded font-medium" style={{ background: "var(--bg-hover)", color: "var(--fg)" }}>
                {res.role}
              </span>
            )}
            <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
              {res.stack || "General"}
              {res.stack_locked ? " · locked" : ""}
            </span>
            {res.subitems.length > 0 && (
              <span className="text-[11px] px-1.5 py-0.5 rounded border" style={{ ...border, color: "var(--fg-dim)" }}>
                {res.subitems.length} {res.subitems.length === 1 ? "sub-item" : "sub-items"}
              </span>
            )}
            {res.cached && (
              <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
                Cached locally
              </span>
            )}
            {linkedMems.length > 0 && (
              <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                {linkedMems.length} taste {linkedMems.length === 1 ? "note" : "notes"}
              </span>
            )}
            {res.safety_flags.length > 0 && (
              <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--danger-bg, rgba(220,38,38,0.12))", color: "var(--danger)" }}>
                {res.safety_flags.length} safety warning
              </span>
            )}
          </div>
          <div className="text-xs mt-0.5 line-clamp-2" style={dim}>
            {res.description}
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            className="text-xs px-1.5 py-1 rounded hover:bg-[var(--bg-hover)]"
            style={{ color: res.pinned ? "var(--accent)" : "var(--fg-dim)" }}
            title={res.pinned ? "Unpin" : "Pin to top"}
            aria-label={res.pinned ? `Unpin ${res.name}` : `Pin ${res.name}`}
            disabled={busy}
            onClick={(e) => void togglePinQuick(e)}
          >
            {res.pinned ? "★" : "☆"}
          </button>
          <button
            type="button"
            className="text-[11px] font-mono px-2 py-1 rounded border hover:bg-[var(--bg-hover)]"
            style={{ ...border, color: "var(--fg-dim)" }}
            title="Copy MCP hub_get call"
            onClick={(e) => void copyMcp(e)}
          >
            {copied ? "Copied!" : mcpCall}
          </button>
          {res.repo && (
            <button
              type="button"
              className="text-[11px] px-2 py-1 rounded border hover:bg-[var(--bg-hover)]"
              style={{ ...border, color: "var(--fg-dim)" }}
              disabled={busy}
              onClick={(e) => void sync(e)}
            >
              Sync
            </button>
          )}
          <button
            type="button"
            className="text-xs px-1.5 py-1 rounded hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--danger)" }}
            title={`Remove ${res.name}`}
            aria-label={`Remove ${res.name}`}
            disabled={busy}
            onClick={(e) => void remove(e)}
          >
            ×
          </button>
        </div>
      </div>

      {open && (
        <div className="px-3 pb-3 pt-2 border-t text-sm space-y-3" style={border}>
          {res.safety_flags.length > 0 && (
            <div className="rounded border p-2 text-xs error-box">
              Safety warnings from scan: {res.safety_flags.join(" · ")}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <label className="text-xs" style={dim}>Display name
              <input className={field + " mt-0.5"} style={border} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="text-xs" style={dim}>Archetype
              <select className={field + " mt-0.5"} style={border} value={kind} onChange={(e) => setKind(e.target.value as ipc.HubKind)}>
                {HUB_KINDS.map((k) => (
                  <option key={k} value={k}>{hubKindLabel(k)}</option>
                ))}
              </select>
            </label>
            <label className="text-xs" style={dim}>Stack / Toolbox
              <input className={field + " mt-0.5"} style={border} list="hub-stacks" value={stack} onChange={(e) => setStack(e.target.value)} />
            </label>
            <label className="text-xs" style={dim}>Role / Stage
              <input className={field + " mt-0.5"} style={border} placeholder="Spec, Critique, 3D..." value={role} onChange={(e) => setRole(e.target.value)} />
            </label>
          </div>

          <label className="block text-xs" style={dim}>When &amp; why to use (summary)
            <input className={field + " mt-0.5"} style={border} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs" style={dim}>Install command (optional)
              <input className={field + " mt-0.5 font-mono"} style={border} placeholder="npm i ... / pip install ..." value={installCmd} onChange={(e) => setInstallCmd(e.target.value)} />
            </label>
            <label className="text-xs" style={dim}>CLI / Run command (optional)
              <input className={field + " mt-0.5 font-mono"} style={border} placeholder="npx ..." value={runCmd} onChange={(e) => setRunCmd(e.target.value)} />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
            <label className="text-xs sm:col-span-1" style={dim}>Tags (comma separated)
              <input className={field + " mt-0.5"} style={border} value={tagText} onChange={(e) => setTagText(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-xs pt-4 cursor-pointer" style={dim}>
              <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
              <span>Pin to top of stack</span>
            </label>
            <label className="flex items-center gap-2 text-xs pt-4 cursor-pointer" style={dim} title="Protect this stack from AI Organize or batch re-classification">
              <input type="checkbox" checked={stackLocked} onChange={(e) => setStackLocked(e.target.checked)} />
              <span>Lock stack (protect from auto-organize)</span>
            </label>
          </div>

          {linkedMems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span style={dim}>Personal taste overlay (auto-attached on <span className="font-mono">hub_get</span>):</span>
              {linkedMems.map((m) => (
                <button
                  key={m.slug}
                  type="button"
                  className="px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)] text-xs"
                  style={border}
                  onClick={() => onOpenMemory(m.slug)}
                >
                  {memoryTitle(m)}
                </button>
              ))}
            </div>
          )}

          {res.subitems.length > 0 && (
            <div className="rounded border p-2.5 space-y-2" style={{ ...border, background: "var(--bg-side)" }}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">
                  Indexed sub-items ({res.subitems.length})
                </span>
                <input
                  className="px-2 py-0.5 rounded border bg-transparent text-xs flex-1 min-w-[10rem]"
                  style={border}
                  aria-label={`Filter sub-items in ${res.name}`}
                  placeholder="Filter components, DESIGN.md specs, skills…"
                  value={subQuery}
                  onChange={(e) => setSubQuery(e.target.value)}
                />
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                {filteredSubs.slice(0, 80).map((sub) => (
                  <div key={sub.name} className="flex items-center gap-2 text-xs py-1 border-b last:border-b-0" style={border}>
                    <button
                      type="button"
                      className="font-mono font-medium hover:underline text-left truncate"
                      style={{ color: "var(--accent)" }}
                      onClick={() => void inspectSubitem(sub)}
                    >
                      {sub.name}
                    </button>
                    <span className="truncate flex-1" style={dim}>
                      {sub.description || sub.rel_path}
                    </span>
                    {(sub.rel_path.toLowerCase().endsWith(".md") || sub.rel_path.toLowerCase().endsWith(".mdc")) && (
                      <button
                        type="button"
                        className="px-1.5 py-0.5 rounded border text-[11px] hover:bg-[var(--bg-hover)] shrink-0"
                        style={{ ...border, color: "var(--accent)" }}
                        disabled={promotingSub === sub.name}
                        title="Promote this markdown skill into your editable Vault Skills tab"
                        onClick={() => void promoteSub(sub)}
                      >
                        {promotingSub === sub.name ? "Promoting…" : "Promote to Skills"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="px-1.5 py-0.5 rounded border font-mono text-[11px] hover:bg-[var(--bg-hover)] shrink-0"
                      style={{ ...border, color: "var(--fg-dim)" }}
                      onClick={() => void copySubMcp(sub)}
                    >
                      {copiedSub === sub.name ? "Copied!" : "Copy call"}
                    </button>
                  </div>
                ))}
                {filteredSubs.length > 80 && (
                  <div className="text-[11px] pt-1" style={dim}>
                    Showing 80 of {filteredSubs.length} matching sub-items — narrow filter or search over MCP via <code>hub_search</code>.
                  </div>
                )}
              </div>
              {subLoading && <p className="text-xs" style={dim}>Loading cached file…</p>}
              {previewSub && (
                <div className="pt-1 space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold">{previewSub.sub.rel_path}</span>
                    <button type="button" className="ml-auto underline" style={dim} onClick={() => setPreviewSub(null)}>
                      Close preview
                    </button>
                  </div>
                  <pre className="p-2 rounded border text-xs whitespace-pre-wrap overflow-auto max-h-56 font-mono" style={{ ...border, background: "var(--bg)" }}>
                    {previewSub.content}
                  </pre>
                </div>
              )}
            </div>
          )}

          <label className="block text-xs" style={dim}>Notes / Overview (markdown sent on <span className="font-mono">hub_get</span>)
            <textarea className={field + " mt-0.5 font-mono text-xs"} style={border} rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>

          <div className="text-xs flex flex-wrap gap-2" style={dim}>
            {res.repo && <span className="font-mono">{shortRepoLabel(res.repo)}{res.commit ? `@${res.commit}` : ""}</span>}
            {res.updated && <span>· updated {res.updated}</span>}
            {res.cached && <span>· cache: _cache/repos/{res.slug}</span>}
          </div>

          <div className="flex gap-2 pt-1">
            <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={() => void save()}>
              Save
            </button>
            <button type="button" className="px-3 py-1 text-sm ml-auto" style={{ color: "var(--danger)" }} disabled={busy} onClick={(e) => void remove(e)}>
              Remove
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Engineering Hub: organize external design repos, spec packs, component libraries, and CLI tools for 3-tier MCP access. */
export function HubView({
  savedMemories,
  libraryItems,
  focusSlug,
  embedded = false,
  externalQuery,
  externalStack,
  externalSection = "all",
  refreshVersion = 0,
  onOpenMemory,
  onOpenSkill,
  onJumpToToolkit,
  onChanged,
  onToast,
}: {
  savedMemories: ipc.Memory[];
  libraryItems: ipc.LibraryItem[];
  focusSlug?: string | null;
  embedded?: boolean;
  externalQuery?: string;
  externalStack?: string;
  externalSection?: "all" | "recipes" | "toolkits";
  refreshVersion?: number;
  onOpenMemory: (slug: string) => void;
  onOpenSkill: (name: string) => void;
  onJumpToToolkit?: (slug: string) => void;
  onChanged: () => void;
  onToast: (t?: Toast) => void;
}) {
  const [items, setItems] = useState<ipc.HubResource[]>([]);
  const [recipes, setRecipes] = useState<ipc.HubRecipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [reindexing, setReindexing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProposal, setAiProposal] = useState<ipc.AiOrganizeProposal | null>(null);
  const [selectedStackSlugs, setSelectedStackSlugs] = useState<Record<string, boolean>>({});
  const [selectedRecipeSlugs, setSelectedRecipeSlugs] = useState<Record<string, boolean>>({});
  const [aiApplying, setAiApplying] = useState(false);
  const [err, setErr] = useState("");
  const [query, setQuery] = useState("");
  const [selectedStack, setSelectedStack] = useState("all");
  const [kindFilter, setKindFilter] = useState<"all" | ipc.HubKind>("all");
  const [openSlugState, setOpenSlugState] = useState<{ forFocus: string | null; slug: string | null } | null>(null);
  const [openRecipeSlug, setOpenRecipeSlug] = useState<string | null>(null);
  const [copiedRecipe, setCopiedRecipe] = useState<string | null>(null);

  // Paste multi-URL / local repo importer
  const [ingestOpen, setIngestOpen] = useState(false);
  const [rawSources, setRawSources] = useState("");
  const [ingestStack, setIngestStack] = useState("");
  const [ingestBusy, setIngestBusy] = useState(false);
  const [ingestFailures, setIngestFailures] = useState<ipc.HubIngestFailure[]>([]);

  // Manual card creation
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<ipc.HubKind>("tool");
  const [newStack, setNewStack] = useState("UI & Design");
  const [newDesc, setNewDesc] = useState("");
  const [newRepo, setNewRepo] = useState("");
  const [newRun, setNewRun] = useState("");
  const [newBody, setNewBody] = useState("");
  const [saving, setSaving] = useState(false);

  // Manual recipe creation
  const [recipeFormOpen, setRecipeFormOpen] = useState(false);
  const [recName, setRecName] = useState("");
  const [recStack, setRecStack] = useState("UI & Design");
  const [recDesc, setRecDesc] = useState("");
  const [recTriggers, setRecTriggers] = useState("");
  const [recSteps, setRecSteps] = useState<ipc.HubRecipeStep[]>([{ resource: "", role: "", instruction: "", item: "" }]);
  const [recSaving, setRecSaving] = useState(false);

  const openSlug =
    openSlugState && openSlugState.forFocus === (focusSlug ?? null)
      ? openSlugState.slug
      : focusSlug ?? null;
  const setOpenSlug = (slug: string | null) => setOpenSlugState({ forFocus: focusSlug ?? null, slug });

  const load = useCallback(async () => {
    try {
      const [list, recs] = await Promise.all([ipc.hubList(), ipc.hubRecipesList()]);
      setItems(list);
      setRecipes(recs);
      setErr("");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    Promise.all([ipc.hubList(), ipc.hubRecipesList()])
      .then(([list, recs]) => {
        if (!live) return;
        setItems(list);
        setRecipes(recs);
        setErr("");
        setLoading(false);
      })
      .catch((e) => {
        if (!live) return;
        setErr(friendlyError(e));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [refreshVersion]);

  const effectiveQuery = embedded ? (externalQuery ?? "") : query;
  const effectiveStack = embedded ? (externalStack ?? "all") : selectedStack;
  const showRecipes = !embedded || externalSection !== "toolkits";
  const showToolkits = !embedded || externalSection !== "recipes";

  const stackSummary = useMemo(() => hubStackCounts(items), [items]);
  const allStackChoices = useMemo(() => {
    const set = new Set<string>(DEFAULT_HUB_STACKS);
    for (const item of items) {
      if (item.stack.trim()) set.add(item.stack.trim());
    }
    return [...set];
  }, [items]);

  const filtered = useMemo(() => {
    if (effectiveStack === "synthesized") return [];
    const list = items.filter((item) => {
      if (effectiveStack === "active" && !item.pinned) return false;
      if (
        effectiveStack !== "all" &&
        effectiveStack !== "active" &&
        normalizeStackName(item.stack) !== normalizeStackName(effectiveStack)
      ) {
        return false;
      }
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;
      return matchesHubQuery(item, effectiveQuery);
    });
    return sortHubResources(list);
  }, [items, effectiveStack, kindFilter, effectiveQuery]);

  const filteredRecipes = useMemo(() => {
    if (!embedded) return recipes;
    const q = effectiveQuery.trim().toLowerCase();
    return recipes.filter((r) => {
      if (effectiveStack === "synthesized") return false;
      if (effectiveStack === "active" && !r.pinned) return false;
      if (
        effectiveStack !== "all" &&
        effectiveStack !== "active" &&
        normalizeStackName(r.stack) !== normalizeStackName(effectiveStack)
      ) {
        return false;
      }
      if (!q) return true;
      return [
        r.slug,
        r.name,
        r.description,
        r.stack,
        r.triggers.join(" "),
        r.steps.map((s) => `${s.resource} ${s.role} ${s.instruction}`).join(" "),
      ].some((f) => f.toLowerCase().includes(q));
    });
  }, [embedded, recipes, effectiveStack, effectiveQuery]);

  const runIngest = async () => {
    if (!rawSources.trim()) {
      setErr("Paste one or more GitHub URLs (even a full video description) or pick a local folder.");
      return;
    }
    setIngestBusy(true);
    setErr("");
    setIngestFailures([]);
    try {
      const res = await ipc.hubIngest(rawSources, ingestStack.trim());
      if (res.imported.length > 0) {
        await load();
        onChanged();
      }
      if (res.failed.length > 0) {
        setIngestFailures(res.failed);
        onToast({
          text: `Added ${res.imported.length} Hub resource(s) (${res.failed.length} skipped — see notes below).`,
        });
      } else {
        setIngestOpen(false);
        setRawSources("");
        onToast({
          text: `Indexed ${res.imported.length} ${res.imported.length === 1 ? "resource" : "resources"} into Engineering Hub.`,
        });
        if (res.imported.length === 1) {
          setOpenSlug(res.imported[0].slug);
        }
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setIngestBusy(false);
    }
  };

  const reindexFilesOnly = async () => {
    if (reindexing) return;
    setReindexing(true);
    setErr("");
    try {
      const updated = await ipc.hubReindexAll(false);
      setItems(updated);
      onChanged();
      onToast({ text: `Re-indexed ${updated.length} Hub resource(s) offline (stacks preserved).` });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setReindexing(false);
    }
  };

  const runAiOrganize = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setErr("");
    try {
      const proposal = await ipc.hubAiOrganize();
      setAiProposal(proposal);
      setSelectedStackSlugs(Object.fromEntries(proposal.stack_changes.map((s) => [s.slug, true])));
      setSelectedRecipeSlugs(Object.fromEntries(proposal.recipes.map((r) => [r.slug, true])));
      if (proposal.stack_changes.length === 0 && proposal.recipes.length === 0) {
        onToast({ text: "Your Hub stacks and recipes already look clean — no changes proposed." });
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setAiBusy(false);
    }
  };

  const applyAiOrganize = async () => {
    if (!aiProposal || aiApplying) return;
    setAiApplying(true);
    setErr("");
    try {
      const stacksToApply = aiProposal.stack_changes.filter((s) => selectedStackSlugs[s.slug]);
      const recipesToApply = aiProposal.recipes.filter((r) => selectedRecipeSlugs[r.slug]);
      const [sCount, rCount] = await ipc.hubApplyAiOrganize(stacksToApply, recipesToApply);
      setAiProposal(null);
      await load();
      onChanged();
      onToast({ text: `Applied ${sCount} stack update(s) and ${rCount} workflow recipe(s).` });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setAiApplying(false);
    }
  };

  const bootstrapOnly = async () => {
    try {
      const recs = await ipc.hubBootstrapRecipes();
      setRecipes(recs);
      onToast({ text: `Workflow recipes ready (${recs.length}).` });
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  const copyRecipeCall = async (slug: string) => {
    try {
      await navigator.clipboard.writeText(`hub_get("recipe:${slug}")`);
      setCopiedRecipe(slug);
      window.setTimeout(() => setCopiedRecipe((cur) => (cur === slug ? null : cur)), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const removeRecipe = async (rec: ipc.HubRecipe) => {
    const ok = await askConfirm({
      title: `Remove recipe "${rec.name}"?`,
      message: "You can recreate or auto-generate default recipes anytime.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    try {
      await ipc.hubRecipeDelete(rec.slug);
      await load();
      onToast({ text: `Removed recipe "${rec.name}".` });
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  const saveNewRecipe = async () => {
    const validSteps = recSteps.filter((s) => s.resource.trim().length > 0);
    if (!recName.trim() || !recDesc.trim() || validSteps.length === 0) {
      setErr("Add a recipe name, summary, and at least one Hub resource step.");
      return;
    }
    setRecSaving(true);
    setErr("");
    try {
      const saved = await ipc.hubRecipeSave({
        slug: "",
        name: recName.trim(),
        description: recDesc.trim(),
        stack: recStack.trim() || "General",
        triggers: parseTags(recTriggers),
        steps: validSteps.map((s) => ({
          resource: s.resource.trim(),
          role: s.role.trim(),
          instruction: s.instruction.trim() || `Apply ${s.resource.trim()}`,
          item: s.item.trim(),
        })),
        pinned: false,
      });
      setRecipeFormOpen(false);
      setRecName("");
      setRecDesc("");
      setRecTriggers("");
      setRecSteps([{ resource: "", role: "", instruction: "", item: "" }]);
      await load();
      setOpenRecipeSlug(saved.slug);
      onToast({ text: `Saved workflow recipe "${saved.name}".` });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setRecSaving(false);
    }
  };

  const jumpToResource = (resource: string) => {
    const target = parseRecipeTarget(resource);
    if (target.kind !== "hub") {
      onOpenSkill(target.id);
      return;
    }
    if (onJumpToToolkit) {
      onJumpToToolkit(target.id);
    } else {
      setSelectedStack("all");
      setKindFilter("all");
      setQuery("");
    }
    setOpenSlug(target.id);
  };

  const createManual = async () => {
    if (!newName.trim() || !newDesc.trim()) {
      setErr("Add both a name and a one-line summary.");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      const nextStack = newStack.trim() || "General";
      const saved = await ipc.hubSave({
        slug: "",
        name: newName.trim(),
        kind: newKind,
        stack: nextStack,
        stack_locked: true,
        role: "",
        description: newDesc.trim(),
        repo: newRepo.trim(),
        commit: "",
        install_cmd: "",
        run_cmd: newRun.trim(),
        tags: [],
        pinned: false,
        cached: false,
        subitems: [],
        safety_flags: [],
        updated: "",
        body: newBody.trim() || newDesc.trim(),
      });
      setCreateOpen(false);
      setNewName("");
      setNewDesc("");
      setNewRepo("");
      setNewRun("");
      setNewBody("");
      onToast({ text: `Saved "${saved.name}" to Engineering Hub.` });
      await load();
      onChanged();
      setOpenSlug(saved.slug);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  const totalSubitems = useMemo(
    () => items.reduce((acc, i) => acc + i.subitems.length, 0),
    [items],
  );

  return (
    <div>
      <datalist id="hub-stacks">
        {allStackChoices.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      {!embedded && (
        <>
          <p className="text-xs mb-3" style={dim}>
            <strong>Hub</strong> holds cached external repos &amp; multi-file toolkits (<span className="font-mono">DESIGN.md</span>, component/motion libs, CLI tools); <strong>Skills</strong> holds your atomic playbooks (<span className="font-mono">SKILL.md</span> / <span className="font-mono">AGENT.md</span> / commands). <strong>Workflow Recipes</strong> chain both on demand via <span className="font-mono">hub_plan(task)</span> — keeping {totalSubitems.toLocaleString()} indexed sub-items out of context until needed.
          </p>

          <div className="flex flex-wrap items-center gap-2 mb-2.5">
            <input
              className={field + " !w-auto flex-1 min-w-[12rem]"}
              style={border}
              aria-label="Search hub resources and sub-items"
              placeholder="Search tools, stacks, or any component / DESIGN.md…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className="px-2 py-1 rounded border bg-transparent text-xs"
              style={border}
              aria-label="Filter by archetype"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as "all" | ipc.HubKind)}
            >
              <option value="all">All types ({items.length})</option>
              {HUB_KINDS.map((k) => (
                <option key={k} value={k}>
                  {hubKindLabel(k)} ({items.filter((i) => i.kind === k).length})
                </option>
              ))}
            </select>
            <button
              type="button"
              className={primary + " text-xs !py-1"}
              style={{ background: "var(--accent)" }}
              onClick={() => {
                setIngestOpen((v) => !v);
                setCreateOpen(false);
                setRecipeFormOpen(false);
              }}
            >
              + Add repos / paste list
            </button>
            <button
              type="button"
              className={secondary + " text-xs !py-1"}
              style={border}
              onClick={() => {
                setCreateOpen((v) => !v);
                setIngestOpen(false);
                setRecipeFormOpen(false);
              }}
            >
              + New tool card
            </button>
            {items.length > 0 && (
              <>
                <button
                  type="button"
                  className={secondary + " text-xs !py-1"}
                  style={border}
                  disabled={reindexing}
                  title="Refresh metadata and indexed sub-items offline without overwriting your custom stacks"
                  onClick={() => void reindexFilesOnly()}
                >
                  {reindexing ? "Re-indexing…" : "Re-index files"}
                </button>
                <button
                  type="button"
                  className={secondary + " text-xs !py-1"}
                  style={border}
                  disabled={aiBusy}
                  title="Use your configured AI model to organize unlocked stacks across any domain and suggest cross-system Workflow Recipes"
                  onClick={() => void runAiOrganize()}
                >
                  {aiBusy ? "Planning with AI…" : "AI Organize & Recipes"}
                </button>
              </>
            )}
          </div>
        </>
      )}

      {err && <div role="alert" className="mb-3 p-2.5 rounded text-sm error-box">{err}</div>}

      {aiProposal && (aiProposal.stack_changes.length > 0 || aiProposal.recipes.length > 0) && (
        <div className="ui-card p-3 mb-3 space-y-2.5 text-xs" style={{ background: "var(--bg-side)", borderColor: "var(--accent)" }}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-sm">AI Organization &amp; Recipe Proposal</span>
            <span className="px-1.5 py-0.5 rounded font-mono text-[11px]" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
              {aiProposal.provider} · {aiProposal.model}
            </span>
            <button type="button" className="ml-auto underline" style={dim} onClick={() => setAiProposal(null)}>
              Dismiss
            </button>
          </div>

          {aiProposal.stack_changes.length > 0 && (
            <div className="space-y-1">
              <div className="font-medium" style={dim}>Unlocked stack &amp; role updates ({aiProposal.stack_changes.length})</div>
              {aiProposal.stack_changes.map((ch) => (
                <label key={ch.slug} className="flex items-start gap-2 rounded border p-2 cursor-pointer" style={{ ...border, background: "var(--bg)" }}>
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={!!selectedStackSlugs[ch.slug]}
                    onChange={(e) => setSelectedStackSlugs((prev) => ({ ...prev, [ch.slug]: e.target.checked }))}
                  />
                  <span className="flex-1">
                    <span className="font-mono font-medium">{ch.slug}</span>:{" "}
                    <span style={dim}>{ch.current_stack}</span> →{" "}
                    <strong style={{ color: "var(--accent)" }}>{ch.proposed_stack}</strong>
                    {ch.proposed_role ? <span> [{ch.proposed_role}]</span> : null}
                    {ch.reason ? <span className="block text-[11px]" style={dim}>{ch.reason}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          )}

          {aiProposal.recipes.length > 0 && (
            <div className="space-y-1">
              <div className="font-medium" style={dim}>Suggested Workflow Recipes ({aiProposal.recipes.length})</div>
              {aiProposal.recipes.map((rec) => (
                <label key={rec.slug} className="flex items-start gap-2 rounded border p-2 cursor-pointer" style={{ ...border, background: "var(--bg)" }}>
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={!!selectedRecipeSlugs[rec.slug]}
                    onChange={(e) => setSelectedRecipeSlugs((prev) => ({ ...prev, [rec.slug]: e.target.checked }))}
                  />
                  <span className="flex-1">
                    <strong>{rec.name}</strong> <span className="font-mono" style={dim}>({rec.slug} · {rec.stack})</span>
                    <span className="block text-[11px]" style={dim}>{rec.description}</span>
                    <span className="block text-[11px] font-mono mt-0.5" style={{ color: "var(--accent)" }}>
                      {rec.steps.map((s) => (s.role ? `[${s.role}] ${s.resource}` : s.resource)).join(" → ")}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              className={primary + " text-xs !py-1"}
              style={{ background: "var(--accent)" }}
              disabled={aiApplying}
              onClick={() => void applyAiOrganize()}
            >
              {aiApplying ? "Applying…" : "Apply selected"}
            </button>
            <button type="button" className="text-xs px-2 py-1" onClick={() => setAiProposal(null)}>Cancel</button>
          </div>
        </div>
      )}

      {showRecipes && (items.length > 0 || libraryItems.length > 0) && (
        <div className="ui-card p-3 mb-3 space-y-2" style={{ background: "var(--bg-side)" }}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold">Workflow Recipes ({filteredRecipes.length})</span>
            <span className="text-[11px]" style={dim}>Ordered pipelines routed via <span className="font-mono">hub_plan(task)</span></span>
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                className="text-[11px] px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
                style={border}
                onClick={() => void bootstrapOnly()}
              >
                Auto-generate
              </button>
              <button
                type="button"
                className="text-[11px] px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
                style={border}
                onClick={() => {
                  setRecipeFormOpen((v) => !v);
                  setCreateOpen(false);
                  setIngestOpen(false);
                  if (!recSteps[0]?.resource && items[0]) {
                    setRecSteps([{ resource: items[0].slug, role: items[0].role || "", instruction: "", item: "" }]);
                  }
                }}
              >
                + New recipe
              </button>
            </div>
          </div>

          {recipeFormOpen && (
            <div className="rounded border p-2.5 space-y-2 text-xs" style={{ ...border, background: "var(--bg)" }}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label>Recipe name
                  <input className={field + " mt-0.5"} style={border} placeholder="e.g. Product Launch UI" value={recName} onChange={(e) => setRecName(e.target.value)} />
                </label>
                <label>Primary stack
                  <input className={field + " mt-0.5"} style={border} list="hub-stacks" value={recStack} onChange={(e) => setRecStack(e.target.value)} />
                </label>
                <label>Task triggers (comma separated)
                  <input className={field + " mt-0.5"} style={border} placeholder="landing page, hero, saas" value={recTriggers} onChange={(e) => setRecTriggers(e.target.value)} />
                </label>
              </div>
              <label className="block">Summary
                <input className={field + " mt-0.5"} style={border} placeholder="When an AI should follow this pipeline" value={recDesc} onChange={(e) => setRecDesc(e.target.value)} />
              </label>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span style={dim}>Ordered steps</span>
                  <button
                    type="button"
                    className="underline text-[11px]"
                    style={{ color: "var(--accent)" }}
                    onClick={() => setRecSteps((prev) => [...prev, { resource: items[0]?.slug || "", role: "", instruction: "", item: "" }])}
                  >
                    + Add step
                  </button>
                </div>
                {recSteps.map((st, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                    <select
                      className="sm:col-span-3 px-2 py-1 rounded border bg-transparent text-xs"
                      style={border}
                      value={st.resource}
                      onChange={(e) => setRecSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, resource: e.target.value } : x)))}
                    >
                      <option value="">Choose Hub tool or Vault skill…</option>
                      <optgroup label="Hub Toolkits">
                        {items.map((it) => (
                          <option key={`h:${it.slug}`} value={it.slug}>{it.slug}</option>
                        ))}
                      </optgroup>
                      {libraryItems.length > 0 && (
                        <optgroup label="Vault Skills, Agents & Commands">
                          {libraryItems.map((lib) => {
                            const refVal = `${kindSingular(lib.kind)}:${lib.name}`;
                            return (
                              <option key={refVal} value={refVal}>
                                {refVal}
                              </option>
                            );
                          })}
                        </optgroup>
                      )}
                    </select>
                    <input
                      className="sm:col-span-2 px-2 py-1 rounded border bg-transparent text-xs"
                      style={border}
                      placeholder="Role (Spec, 3D…)"
                      value={st.role}
                      onChange={(e) => setRecSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)))}
                    />
                    <input
                      className="sm:col-span-6 px-2 py-1 rounded border bg-transparent text-xs"
                      style={border}
                      placeholder="Instruction for this step"
                      value={st.instruction}
                      onChange={(e) => setRecSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, instruction: e.target.value } : x)))}
                    />
                    <button
                      type="button"
                      className="sm:col-span-1 text-xs text-center"
                      style={{ color: "var(--danger)" }}
                      disabled={recSteps.length <= 1}
                      onClick={() => setRecSteps((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <button type="button" className={primary + " text-xs !py-1"} style={{ background: "var(--accent)" }} disabled={recSaving} onClick={() => void saveNewRecipe()}>
                  {recSaving ? "Saving…" : "Save recipe"}
                </button>
                <button type="button" className="text-xs px-2 py-1" onClick={() => setRecipeFormOpen(false)}>Cancel</button>
              </div>
            </div>
          )}

          {filteredRecipes.length === 0 ? (
            <p className="text-xs" style={dim}>
              No matching workflow recipes. Click <strong>Auto-generate</strong> or <strong>AI Organize &amp; Recipes</strong> to build pipelines from your installed Hub tools and Vault skills.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {filteredRecipes.map((rec) => {
                const isOpen = openRecipeSlug === rec.slug;
                return (
                  <div key={rec.slug} className="rounded border p-2 text-xs" style={{ ...border, background: "var(--bg)" }}>
                    <div className="flex items-start gap-1.5">
                      <button
                        type="button"
                        className="flex-1 min-w-0 text-left"
                        aria-expanded={isOpen}
                        onClick={() => setOpenRecipeSlug(isOpen ? null : rec.slug)}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-medium">{rec.name}</span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
                            {rec.stack}
                          </span>
                          <span className="text-[11px]" style={dim}>
                            {rec.steps.length} steps
                          </span>
                        </div>
                        <div className="text-[11px] mt-0.5 line-clamp-1" style={dim}>{rec.description}</div>
                      </button>
                      <button
                        type="button"
                        className="text-[11px] font-mono px-1.5 py-0.5 rounded border hover:bg-[var(--bg-hover)] shrink-0"
                        style={{ ...border, color: "var(--fg-dim)" }}
                        onClick={() => void copyRecipeCall(rec.slug)}
                      >
                        {copiedRecipe === rec.slug ? "Copied!" : "Copy call"}
                      </button>
                      <button
                        type="button"
                        className="text-xs px-1 rounded hover:bg-[var(--bg-hover)] shrink-0"
                        style={{ color: "var(--danger)" }}
                        title={`Remove ${rec.name}`}
                        onClick={() => void removeRecipe(rec)}
                      >
                        ×
                      </button>
                    </div>
                    {isOpen && (
                      <ol className="mt-2 pt-2 border-t space-y-1" style={border}>
                        {rec.steps.map((st, idx) => (
                          <li key={`${st.resource}-${idx}`} className="flex items-start gap-1.5 text-[11px]">
                            <span style={dim}>{idx + 1}.</span>
                            {st.role && (
                              <span className="px-1 rounded shrink-0" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                                {st.role}
                              </span>
                            )}
                            <button
                              type="button"
                              className="font-mono font-medium hover:underline shrink-0"
                              style={{ color: "var(--accent)" }}
                              onClick={() => jumpToResource(st.resource)}
                            >
                              {st.resource}
                            </button>
                            <span style={dim}>{st.instruction}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!embedded && stackSummary.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3 pb-2.5 border-b text-xs" style={border} role="navigation" aria-label="Hub stacks">
          <button
            type="button"
            className="px-2.5 py-1 rounded-full border"
            style={{
              ...border,
              background: selectedStack === "all" ? "var(--accent-soft)" : undefined,
              color: selectedStack === "all" ? "var(--accent)" : "var(--fg-dim)",
              fontWeight: selectedStack === "all" ? 600 : 400,
            }}
            onClick={() => setSelectedStack("all")}
          >
            All stacks ({items.length})
          </button>
          {stackSummary.map((s) => {
            const active = selectedStack === s.stack;
            return (
              <button
                key={s.stack}
                type="button"
                className="px-2.5 py-1 rounded-full border"
                style={{
                  ...border,
                  background: active ? "var(--accent-soft)" : undefined,
                  color: active ? "var(--accent)" : "var(--fg-dim)",
                  fontWeight: active ? 600 : 400,
                }}
                onClick={() => setSelectedStack(s.stack)}
              >
                {s.stack} ({s.count}{s.subitems > 0 ? ` · ${s.subitems} items` : ""})
              </button>
            );
          })}
        </div>
      )}

      {ingestOpen && (
        <div className="ui-card p-3.5 mb-3 space-y-2.5" style={{ background: "var(--bg-side)" }}>
          <div className="flex items-center gap-2">
            <div className="font-semibold text-sm">Add GitHub Repositories or Resource List</div>
            <button type="button" className="ml-auto text-xs underline" style={dim} onClick={() => setIngestOpen(false)}>Close</button>
          </div>
          <p className="text-xs" style={dim}>
            Paste a single repo URL, browse a local folder, or paste an entire video description / link list. Each repo is shallow-cloned into local cache (<span className="font-mono">_cache/repos/</span>), safety-scanned, classified, and sub-indexed.
          </p>
          <textarea
            className={field + " font-mono text-xs"}
            style={border}
            rows={5}
            placeholder={"Paste GitHub URLs or a full resource list here...\nhttps://github.com/pbakaus/impeccable\nhttps://github.com/DavidHDev/react-bits"}
            value={rawSources}
            onChange={(e) => setRawSources(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs flex items-center gap-1.5" style={dim}>
              <span>Assign stack:</span>
              <input
                className="px-2 py-1 rounded border bg-transparent text-xs w-44"
                style={border}
                list="hub-stacks"
                placeholder="Auto-detect"
                value={ingestStack}
                onChange={(e) => setIngestStack(e.target.value)}
              />
            </label>
            <button
              type="button"
              className={secondary + " text-xs !py-1"}
              style={border}
              onClick={async () => {
                const dir = await openDialog({ directory: true, title: "Choose local repository folder" });
                if (typeof dir === "string" && dir) {
                  setRawSources(dir);
                }
              }}
            >
              Browse local folder…
            </button>
            <button
              type="button"
              className={primary + " text-xs !py-1 ml-auto"}
              style={{ background: "var(--accent)" }}
              disabled={ingestBusy}
              onClick={() => void runIngest()}
            >
              {ingestBusy ? "Cloning & indexing…" : "Ingest into Hub"}
            </button>
          </div>
          {ingestFailures.length > 0 && (
            <div className="rounded border p-2.5 text-xs error-box space-y-1">
              <div className="font-semibold">Some entries need full URLs or failed to clone:</div>
              <ul className="pl-4 list-disc space-y-0.5">
                {ingestFailures.map((f, i) => (
                  <li key={`${f.source}-${i}`}>
                    {f.source ? <span className="font-mono font-semibold">{f.source}: </span> : null}
                    {f.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {createOpen && (
        <div className="ui-card p-3 mb-3 space-y-2.5 text-sm">
          <div className="font-medium">New Manual Engineering Hub Resource</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="text-xs" style={dim}>Name
              <input className={field + " mt-0.5"} style={border} autoFocus placeholder="e.g. Blender to Web" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </label>
            <label className="text-xs" style={dim}>Archetype
              <select className={field + " mt-0.5"} style={border} value={newKind} onChange={(e) => setNewKind(e.target.value as ipc.HubKind)}>
                {HUB_KINDS.map((k) => (
                  <option key={k} value={k}>{hubKindLabel(k)}</option>
                ))}
              </select>
            </label>
            <label className="text-xs" style={dim}>Stack
              <input className={field + " mt-0.5"} style={border} list="hub-stacks" value={newStack} onChange={(e) => setNewStack(e.target.value)} />
            </label>
          </div>
          <label className="block text-xs" style={dim}>Summary (when to use)
            <input className={field + " mt-0.5"} style={border} placeholder="e.g. Export interactive 3D scenes from Blender into Three.js/React" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs" style={dim}>Repository URL (optional)
              <input className={field + " mt-0.5 font-mono"} style={border} value={newRepo} onChange={(e) => setNewRepo(e.target.value)} />
            </label>
            <label className="text-xs" style={dim}>CLI / Run command (optional)
              <input className={field + " mt-0.5 font-mono"} style={border} value={newRun} onChange={(e) => setNewRun(e.target.value)} />
            </label>
          </div>
          <label className="block text-xs" style={dim}>Instructions / Usage notes (markdown)
            <textarea className={field + " mt-0.5 font-mono text-xs"} style={border} rows={5} value={newBody} onChange={(e) => setNewBody(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={saving} onClick={() => void createManual()}>
              {saving ? "Saving…" : "Save to Hub"}
            </button>
            <button type="button" className="px-3 py-1 text-sm" onClick={() => setCreateOpen(false)}>Cancel</button>
          </div>
        </div>
      )}

      {showToolkits && (
        <>
          {embedded && filtered.length > 0 && (
            <div className="flex items-center gap-2 mb-2 mt-1">
              <span className="text-xs font-semibold uppercase tracking-wide" style={dim}>
                External Toolkits &amp; Repos ({filtered.length})
              </span>
              <button
                type="button"
                className="ml-auto text-[11px] px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
                style={border}
                onClick={() => setCreateOpen((v) => !v)}
              >
                + New tool card
              </button>
            </div>
          )}
          {loading ? (
            <p className="text-sm" style={dim}>Loading Engineering Hub…</p>
          ) : filtered.length === 0 ? (
            embedded ? null : (
              <div className="ui-card p-4 text-sm space-y-2" style={{ background: "var(--bg-side)" }}>
                <div className="font-medium">
                  {items.length === 0 ? "Your Engineering Hub is ready" : "No matching Hub resources"}
                </div>
                <p className="text-xs" style={dim}>
                  {items.length === 0
                    ? "Click \"+ Add repos / paste list\" and paste GitHub URLs for design systems, React/motion component libraries, skill packs, or CLI tools. AI agents will discover stacks on demand and pull only the exact component or spec needed."
                    : "Try clearing the search box or switching stacks."}
                </p>
              </div>
            )
          ) : (
            filtered.map((res) => (
              <HubResourceCard
                key={`${res.slug}:${res.updated}:${res.pinned}:${res.stack}:${res.stack_locked}:${res.role}:${res.subitems.length}`}
                res={res}
                savedMemories={savedMemories}
                open={openSlug === res.slug}
                onToggle={() => setOpenSlug(openSlug === res.slug ? null : res.slug)}
                onOpenMemory={onOpenMemory}
                onDone={(msg) => {
                  setOpenSlug(null);
                  onToast({ text: msg });
                  void load();
                  onChanged();
                }}
                onError={(e) => setErr(e)}
              />
            ))
          )}
        </>
      )}
    </div>
  );
}
