import { useCallback, useEffect, useMemo, useState } from "react";
import { askConfirm } from "../lib/dialogs";
import { friendlyError } from "../lib/errors";
import { DEFAULT_HUB_STACKS, parseRecipeTarget } from "../lib/hub";
import * as ipc from "../lib/ipc";
import { memoryTitle, parseTags } from "../lib/memory";
import { kindLabel, kindSingular, mcpCallFor } from "../lib/skills";
import {
  buildToolboxRows,
  paginateRows,
  unifiedStackCounts,
  type ToolboxRow,
  type ToolboxSort,
  type ToolboxTypeFilter,
} from "../lib/toolbox";
import { useDismiss } from "../lib/useDismiss";
import { useStore } from "../store";
import { InspectorDrawer } from "./InspectorDrawer";
import { Icon } from "./icons";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2.5 py-1.5 rounded-lg border bg-transparent outline-none text-xs";

type Toast = { text: string; undo?: () => Promise<void> };

function HubInspectorBody({
  res,
  savedMemories,
  tab,
  onOpenMemory,
  onDone,
  onError,
}: {
  res: ipc.HubResource;
  savedMemories: ipc.Memory[];
  tab: "overview" | "second" | "mcp";
  onOpenMemory: (slug: string) => void;
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [role, setRole] = useState(res.role);
  const [description, setDescription] = useState(res.description);
  const [installCmd, setInstallCmd] = useState(res.install_cmd);
  const [runCmd, setRunCmd] = useState(res.run_cmd);
  const [tasteInput, setTasteInput] = useState("");
  const [subQuery, setSubQuery] = useState("");
  const [previewSub, setPreviewSub] = useState<{ sub: ipc.HubSubItem; content: string } | null>(null);
  const [subLoading, setSubLoading] = useState(false);
  const [promotingSub, setPromotingSub] = useState<string | null>(null);
  const [promotedNames, setPromotedNames] = useState<Record<string, boolean>>({});
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [busy, setBusy] = useState(false);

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

  const saveMeta = async () => {
    setBusy(true);
    try {
      await ipc.hubSave({
        ...res,
        role: role.trim(),
        description: description.trim(),
        install_cmd: installCmd.trim(),
        run_cmd: runCmd.trim(),
      });
      onDone(`Saved "${res.name}".`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const addTasteNote = async () => {
    const text = tasteInput.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const slug = await ipc.memoryCreate({
        name: `${res.name} taste`,
        type: "preference",
        description: text.slice(0, 120),
        body: text,
        scope: "global",
        trigger: "",
        tags: [res.slug],
        surface: "digest",
        share: "any",
      });
      await ipc.memoryLinkArtifact(slug, `hub:${res.slug}`, false);
      setTasteInput("");
      onDone(`Added personal taste rule for "${res.name}".`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const openSubitem = async (sub: ipc.HubSubItem) => {
    if (previewSub?.sub.name === sub.name) {
      setPreviewSub(null);
      return;
    }
    setSubLoading(true);
    try {
      const [meta, content] = await ipc.hubReadSubitem(res.slug, sub.name);
      setPreviewSub({ sub: meta, content });
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setSubLoading(false);
    }
  };

  const promoteSub = async (sub: ipc.HubSubItem) => {
    if (promotingSub) return;
    setPromotingSub(sub.name);
    try {
      const created = await ipc.hubPromoteSubitem(res.slug, sub.name);
      setPromotedNames((p) => ({ ...p, [sub.name]: true }));
      onDone(`Promoted "${created.name}" to Vault Skills.`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setPromotingSub(null);
    }
  };

  const removeToolkit = async () => {
    const ok = await askConfirm({
      title: `Remove "${res.name}" from Toolbox?`,
      message: "Removes this cached toolkit and its local clone under _hub/cache.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await ipc.hubDelete(res.slug);
      onDone(`Removed "${res.name}".`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  if (tab === "second") {
    return (
      <div className="space-y-3">
        {res.subitems.length === 0 ? (
          <p style={dim}>No individual sub-items indexed for this toolkit.</p>
        ) : (
          <>
            <input
              type="text"
              className={field}
              style={{ borderColor: "var(--border-strong)" }}
              aria-label="Filter sub-items"
              placeholder={`Filter ${res.subitems.length} sub-items…`}
              value={subQuery}
              onChange={(e) => setSubQuery(e.target.value)}
            />
            <div className="space-y-2">
              {filteredSubs.slice(0, 60).map((s) => {
                const isPromoted = !!promotedNames[s.name];
                const isOpen = previewSub?.sub.name === s.name;
                return (
                  <div
                    key={s.name}
                    className="rounded-lg border p-2.5 space-y-1.5"
                    style={{ ...border, background: "var(--bg-surface)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        className="font-mono font-semibold text-left truncate hover:underline"
                        style={{ color: "var(--fg)" }}
                        onClick={() => void openSubitem(s)}
                      >
                        {s.title || s.name}
                      </button>
                      <button
                        type="button"
                        disabled={promotingSub === s.name}
                        className="px-2 py-0.5 rounded border shrink-0 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                        style={{
                          ...border,
                          background: isPromoted ? "var(--mint-bg)" : undefined,
                          color: isPromoted ? "var(--mint)" : "var(--fg)",
                        }}
                        onClick={() => void promoteSub(s)}
                      >
                        {promotingSub === s.name ? "Promoting…" : isPromoted ? "Promoted ✓" : "Promote to Skill"}
                      </button>
                    </div>
                    {s.description && <div style={dim}>{s.description}</div>}
                    {subLoading && !isOpen && <div style={dim}>Loading preview…</div>}
                    {isOpen && previewSub && (
                      <pre
                        className="mt-1.5 p-2 rounded border font-mono whitespace-pre-wrap max-h-48 overflow-y-auto"
                        style={{ ...border, background: "var(--bg)" }}
                      >
                        {previewSub.content}
                      </pre>
                    )}
                  </div>
                );
              })}
              {filteredSubs.length > 60 && (
                <div style={dim}>Showing first 60 of {filteredSubs.length} matches. Narrow filter above.</div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  if (tab === "mcp") {
    return (
      <div className="space-y-3">
        <p style={dim}>Connected IDEs fetch this toolkit on demand without filling session context:</p>
        <pre className="p-3 rounded-lg border font-mono whitespace-pre-wrap" style={{ ...border, background: "var(--bg-surface)" }}>
          {mcpCall}
        </pre>
        <button
          type="button"
          className="w-full py-2 rounded-lg font-semibold text-on-accent"
          style={{ background: "var(--accent)" }}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(mcpCall);
              setCopiedMcp(true);
              window.setTimeout(() => setCopiedMcp(false), 1600);
            } catch {
              // ignore
            }
          }}
        >
          {copiedMcp ? "Copied MCP Snippet!" : "Copy MCP Call"}
        </button>
        <div className="pt-3 border-t" style={border}>
          <button
            type="button"
            disabled={busy}
            className="w-full py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)]"
            style={{ ...border, color: "var(--danger)" }}
            onClick={() => void removeToolkit()}
          >
            Remove Toolkit from Vault
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {res.safety_flags.length > 0 && (
        <div className="p-2.5 rounded-lg error-box">
          Safety flags: {res.safety_flags.join(" · ")}
        </div>
      )}

      <div className="rounded-lg border p-3 space-y-2" style={{ ...border, background: "var(--bg-surface)" }}>
        <label className="block" style={dim}>
          Role
          <input className={field + " mt-1"} style={border} value={role} onChange={(e) => setRole(e.target.value)} />
        </label>
        <label className="block" style={dim}>
          Description
          <textarea className={field + " mt-1"} style={border} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="block" style={dim}>
            Install cmd
            <input className={field + " mt-1 font-mono"} style={border} value={installCmd} onChange={(e) => setInstallCmd(e.target.value)} />
          </label>
          <label className="block" style={dim}>
            Run cmd
            <input className={field + " mt-1 font-mono"} style={border} value={runCmd} onChange={(e) => setRunCmd(e.target.value)} />
          </label>
        </div>
        <div className="flex items-center justify-between pt-1">
          <span className="font-mono truncate max-w-[14rem]" style={dim} title={res.repo}>
            {res.repo || res.slug}
          </span>
          <button
            type="button"
            disabled={busy}
            className="px-3 py-1 rounded-lg border font-medium hover:bg-[var(--bg-hover)] disabled:opacity-40"
            style={{ borderColor: "var(--border-strong)" }}
            onClick={() => void saveMeta()}
          >
            {busy ? "Saving…" : "Save details"}
          </button>
        </div>
      </div>

      <div className="space-y-2 pt-1">
        <div className="font-semibold">Personal Taste Overlay ({linkedMems.length})</div>
        <p style={dim}>Linked preferences injected whenever an AI plans with this toolkit.</p>
        {linkedMems.length === 0 ? (
          <div className="p-2.5 rounded-lg border border-dashed" style={{ ...border, color: "var(--fg-dim)" }}>
            No personal rules linked yet.
          </div>
        ) : (
          <div className="space-y-1.5">
            {linkedMems.map((m) => (
              <button
                key={m.slug}
                type="button"
                className="w-full text-left p-2.5 rounded-lg border hover:bg-[var(--bg-hover)]"
                style={{ ...border, background: "var(--bg-surface)" }}
                onClick={() => onOpenMemory(m.slug)}
              >
                <div className="font-medium">{memoryTitle(m)}</div>
                {m.body && <div className="line-clamp-2 mt-0.5" style={dim}>{m.body}</div>}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void addTasteNote();
          }}
        >
          <input
            type="text"
            className={field}
            style={{ borderColor: "var(--border-strong)" }}
            placeholder="Add personal rule (e.g. Never use heavy drop shadows)…"
            value={tasteInput}
            onChange={(e) => setTasteInput(e.target.value)}
          />
          <button
            type="submit"
            disabled={busy || !tasteInput.trim()}
            className="px-3 py-1.5 rounded-lg font-medium text-on-accent shrink-0 disabled:opacity-40"
            style={{ background: "var(--accent)" }}
          >
            Add
          </button>
        </form>
      </div>
    </div>
  );
}

function SkillInspectorBody({
  item,
  savedMemories,
  tab,
  onOpenMemory,
  onDone,
  onError,
}: {
  item: ipc.LibraryItem;
  savedMemories: ipc.Memory[];
  tab: "overview" | "second" | "mcp";
  onOpenMemory: (slug: string) => void;
  onDone: (msg: string, selectId?: string) => void;
  onError: (msg: string) => void;
}) {
  const [description, setDescription] = useState(item.description);
  const [body, setBody] = useState(item.body);
  const [category, setCategory] = useState(item.category);
  const [tagText, setTagText] = useState(item.tags.join(", "));
  const [toolsText, setToolsText] = useState(item.tools.join(", "));
  const [model, setModel] = useState(item.model);
  const [argHint, setArgHint] = useState(item.argument_hint ?? "");
  const [busy, setBusy] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);

  const isVault = item.source === "vault";
  const linkKey = `${kindSingular(item.kind)}:${item.name}`.toLowerCase();
  const linkedMems = savedMemories.filter(
    (m) =>
      m.linked.some((l) => l.toLowerCase() === linkKey) ||
      m.tags.some((t) => t.trim().toLowerCase() === item.name.toLowerCase()),
  );
  const mcpCall = mcpCallFor(item);

  const save = async () => {
    setBusy(true);
    try {
      await ipc.vaultSkillSave({
        kind: item.kind,
        name: item.name,
        description: description.trim() || item.description,
        body,
        tools: parseTags(toolsText),
        model,
        tags: parseTags(tagText),
        origin: item.origin || "user",
        source_repo: item.source_repo,
        source_commit: item.source_commit,
        category: category.trim() || "General",
        pinned: item.pinned,
        argument_hint: item.kind === "commands" ? argHint.trim() : undefined,
      });
      onDone(`Saved "${item.name}".`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async () => {
    const copyName = `${item.name}-copy`;
    setBusy(true);
    try {
      await ipc.vaultSkillSave({
        kind: item.kind,
        name: copyName,
        description: description.trim() || item.description,
        body: body.trim() || item.body,
        tags: parseTags(tagText),
        tools: parseTags(toolsText),
        model,
        argument_hint: item.kind === "commands" ? argHint.trim() : undefined,
        origin: "user",
        category: category.trim() || item.category,
        pinned: false,
      });
      onDone(`Duplicated as "${copyName}".`, `skill:${item.kind}:${copyName}`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await askConfirm({
      title: `Remove "${item.name}" from vault?`,
      message: "Moves to the vault's _trash folder so it can be recovered.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await ipc.vaultSkillDelete(item.kind, item.name);
      onDone(`Removed "${item.name}" (kept in _trash).`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  if (tab === "second") {
    return (
      <div className="space-y-3">
        <div className="rounded-lg border p-3 space-y-2" style={{ ...border, background: "var(--bg-surface)" }}>
          <label className="block" style={dim}>
            Description
            <input className={field + " mt-1"} style={border} value={description} onChange={(e) => setDescription(e.target.value)} readOnly={!isVault} />
          </label>
          <label className="block" style={dim}>
            Stack / Category
            <input
              list="toolbox-stacks-list"
              className={field + " mt-1"}
              style={border}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              readOnly={!isVault}
            />
            <datalist id="toolbox-stacks-list">
              {DEFAULT_HUB_STACKS.map((s) => <option key={s} value={s} />)}
            </datalist>
          </label>
          <label className="block" style={dim}>
            Tags (comma separated)
            <input className={field + " mt-1"} style={border} value={tagText} onChange={(e) => setTagText(e.target.value)} readOnly={!isVault} />
          </label>
          {item.kind === "commands" && (
            <label className="block" style={dim}>
              Argument hint
              <input className={field + " mt-1 font-mono"} style={border} value={argHint} onChange={(e) => setArgHint(e.target.value)} readOnly={!isVault} />
            </label>
          )}
          {item.kind !== "commands" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block" style={dim}>
                Allowed tools
                <input className={field + " mt-1 font-mono"} style={border} value={toolsText} onChange={(e) => setToolsText(e.target.value)} readOnly={!isVault} />
              </label>
              <label className="block" style={dim}>
                Model
                <input className={field + " mt-1 font-mono"} style={border} value={model} onChange={(e) => setModel(e.target.value)} readOnly={!isVault} />
              </label>
            </div>
          )}
          <div style={dim}>
            Source: <span className="font-mono">{item.source_repo || item.path}</span>
          </div>
          {isVault && (
            <button
              type="button"
              disabled={busy}
              className="px-3 py-1.5 rounded-lg font-medium text-on-accent disabled:opacity-40"
              style={{ background: "var(--accent)" }}
              onClick={() => void save()}
            >
              {busy ? "Saving…" : "Save Metadata"}
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold">Linked Memories ({linkedMems.length})</div>
          {linkedMems.length === 0 ? (
            <p style={dim}>No memories linked yet.</p>
          ) : (
            linkedMems.map((m) => (
              <button
                key={m.slug}
                type="button"
                className="w-full text-left p-2.5 rounded-lg border hover:bg-[var(--bg-hover)]"
                style={{ ...border, background: "var(--bg-surface)" }}
                onClick={() => onOpenMemory(m.slug)}
              >
                {memoryTitle(m)}
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  if (tab === "mcp") {
    return (
      <div className="space-y-3">
        <p style={dim}>IDEs call this directly on demand:</p>
        <pre className="p-3 rounded-lg border font-mono whitespace-pre-wrap" style={{ ...border, background: "var(--bg-surface)" }}>
          {mcpCall}
        </pre>
        <button
          type="button"
          className="w-full py-2 rounded-lg font-semibold text-on-accent"
          style={{ background: "var(--accent)" }}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(mcpCall);
              setCopiedMcp(true);
              window.setTimeout(() => setCopiedMcp(false), 1600);
            } catch {
              // ignore
            }
          }}
        >
          {copiedMcp ? "Copied MCP Snippet!" : "Copy MCP Call"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <label className="block" style={dim}>
        Instructions (Markdown)
        <textarea
          rows={14}
          readOnly={!isVault}
          className={field + " mt-1 font-mono leading-relaxed"}
          style={{ borderColor: "var(--border-strong)", background: "var(--bg-surface)" }}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {isVault ? (
          <>
            <button
              type="button"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg font-semibold text-on-accent disabled:opacity-40"
              style={{ background: "var(--accent)" }}
              onClick={() => void save()}
            >
              {busy ? "Saving…" : "Save Instructions"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--bg-hover)]"
              style={border}
              onClick={() => void duplicate()}
            >
              Duplicate
            </button>
            <button
              type="button"
              disabled={busy}
              className="ml-auto px-3 py-1.5 rounded-lg border hover:bg-[var(--bg-hover)]"
              style={{ ...border, color: "var(--danger)" }}
              onClick={() => void remove()}
            >
              Remove
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            className="px-3.5 py-1.5 rounded-lg font-semibold text-on-accent disabled:opacity-40"
            style={{ background: "var(--accent)" }}
            onClick={() => void duplicate()}
          >
            Copy to Vault Skills Bank
          </button>
        )}
      </div>
    </div>
  );
}

/** Unified Toolbox: single paginated capability table + collapsible Recipes + closed-by-default Inspector Drawer. */
export function ToolboxView({
  savedMemories,
  libraryItems,
  hubItems,
  focusSkill,
  focusHub,
  onOpenMemory,
  onChanged,
  onToast,
}: {
  savedMemories: ipc.Memory[];
  libraryItems: ipc.LibraryItem[];
  hubItems: ipc.HubResource[];
  focusSkill?: string | null;
  focusHub?: string | null;
  onOpenMemory: (slug: string) => void;
  onChanged: () => void;
  onToast: (t?: Toast) => void;
}) {
  const toolboxStack = useStore((s) => s.toolboxStack);
  const setToolboxStack = useStore((s) => s.setToolboxStack);
  const setToolboxSummary = useStore((s) => s.setToolboxSummary);
  const createAction = useStore((s) => s.createAction);
  const setCreateAction = useStore((s) => s.setCreateAction);
  const setIngestModalOpen = useStore((s) => s.setIngestModalOpen);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<ToolboxTypeFilter>("all");
  const [sortBy, setSortBy] = useState<ToolboxSort>("upfront");
  const [page, setPage] = useState(1);
  const [recipesOpen, setRecipesOpen] = useState(true);
  const [recipes, setRecipes] = useState<ipc.HubRecipe[]>([]);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useDismiss(overflowOpen, () => setOverflowOpen(false));

  const focusToken = focusHub ? `hub:${focusHub}` : focusSkill ? `skill:${focusSkill}` : null;
  const [drawerSel, setDrawerSel] = useState<{ forFocus: string | null; id: string | null }>({
    forFocus: focusToken,
    id: focusToken
      ? focusHub
        ? `hub:${focusHub}`
        : libraryItems.find((i) => `${i.kind}:${i.name}` === focusSkill || i.name === focusSkill)
          ? `skill:${libraryItems.find((i) => `${i.kind}:${i.name}` === focusSkill || i.name === focusSkill)!.kind}:${libraryItems.find((i) => `${i.kind}:${i.name}` === focusSkill || i.name === focusSkill)!.name}`
          : null
      : null,
  });
  const [drawerTab, setDrawerTab] = useState<"overview" | "second" | "mcp">("overview");

  // Creation drawer state
  const [newName, setNewName] = useState("");
  const [newStack, setNewStack] = useState("UI & Design");
  const [newDesc, setNewDesc] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newBusy, setNewBusy] = useState(false);

  // Maintenance states
  const [reindexing, setReindexing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProposal, setAiProposal] = useState<ipc.AiOrganizeProposal | null>(null);
  const [selectedStackSlugs, setSelectedStackSlugs] = useState<Record<string, boolean>>({});
  const [selectedRecipeSlugs, setSelectedRecipeSlugs] = useState<Record<string, boolean>>({});
  const [aiApplying, setAiApplying] = useState(false);
  const [synthBusy, setSynthBusy] = useState(false);
  const [synthProposals, setSynthProposals] = useState<ipc.SkillProposal[]>([]);
  const [err, setErr] = useState("");

  const loadRecipes = useCallback(async () => {
    try {
      const list = await ipc.hubRecipesList();
      setRecipes(list);
    } catch {
      setRecipes([]);
    }
  }, []);

  useEffect(() => {
    let live = true;
    ipc
      .hubRecipesList()
      .then((list) => {
        if (live) setRecipes(list);
      })
      .catch(() => {
        if (live) setRecipes([]);
      });
    return () => {
      live = false;
    };
  }, [libraryItems.length, hubItems.length]);

  const stacks = useMemo(
    () => unifiedStackCounts(libraryItems, hubItems),
    [libraryItems, hubItems],
  );

  useEffect(() => {
    const activePlaybooks = libraryItems.filter((i) => i.pinned || i.synthesized).length;
    const pinnedToolkits = hubItems.filter((h) => h.pinned).length;
    setToolboxSummary({
      total: libraryItems.length + hubItems.length,
      active: activePlaybooks + pinnedToolkits,
      synthesized: libraryItems.filter((i) => i.synthesized).length,
      recipes: recipes.length,
      stacks: stacks.map((s) => ({ stack: s.stack, total: s.total })),
    });
  }, [libraryItems, hubItems, recipes.length, stacks, setToolboxSummary]);

  const allRows = useMemo(
    () =>
      buildToolboxRows({
        libraryItems,
        hubItems,
        stackFilter: toolboxStack,
        typeFilter,
        query,
        sortBy,
      }),
    [libraryItems, hubItems, toolboxStack, typeFilter, query, sortBy],
  );

  const paged = useMemo(() => paginateRows(allRows, page, 25), [allRows, page]);

  const resolvedSelectedId = useMemo(() => {
    if (drawerSel.forFocus === focusToken) return drawerSel.id;
    if (focusHub) return `hub:${focusHub}`;
    if (focusSkill) {
      const match = libraryItems.find((i) => `${i.kind}:${i.name}` === focusSkill || i.name === focusSkill);
      return match ? `skill:${match.kind}:${match.name}` : null;
    }
    return null;
  }, [drawerSel, focusToken, focusHub, focusSkill, libraryItems]);

  const setSelectedId = useCallback(
    (id: string | null) => setDrawerSel({ forFocus: focusToken, id }),
    [focusToken],
  );

  const selectedRow: ToolboxRow | null = useMemo(() => {
    if (!resolvedSelectedId) return null;
    return (
      allRows.find((r) => r.id === resolvedSelectedId) ??
      buildToolboxRows({
        libraryItems,
        hubItems,
        stackFilter: "all",
        typeFilter: "all",
        query: "",
        sortBy: "upfront",
      }).find((r) => r.id === resolvedSelectedId) ??
      null
    );
  }, [resolvedSelectedId, allRows, libraryItems, hubItems]);

  const selectedIndex = selectedRow ? allRows.findIndex((r) => r.id === selectedRow.id) : -1;

  // Keyboard ↑ / ↓ stepping when Inspector Drawer is open
  useEffect(() => {
    if (!selectedRow) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? "";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (e.key === "ArrowDown" && selectedIndex >= 0 && selectedIndex < allRows.length - 1) {
        e.preventDefault();
        setSelectedId(allRows[selectedIndex + 1].id);
      } else if (e.key === "ArrowUp" && selectedIndex > 0) {
        e.preventDefault();
        setSelectedId(allRows[selectedIndex - 1].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedRow, selectedIndex, allRows, setSelectedId]);

  const visibleRecipes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recipes.filter((r) => {
      if (typeFilter === "playbooks" || typeFilter === "toolkits") return false;
      if (
        toolboxStack !== "all" &&
        toolboxStack !== "recipes" &&
        toolboxStack !== "active" &&
        toolboxStack !== "synthesized" &&
        r.stack.toLowerCase() !== toolboxStack.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const hay = `${r.name} ${r.description} ${r.stack} ${r.steps.map((s) => s.resource).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [recipes, query, typeFilter, toolboxStack]);

  const hasFilters = query.trim() !== "" || toolboxStack !== "all" || typeFilter !== "all";
  const clearFilters = () => {
    setQuery("");
    setTypeFilter("all");
    setToolboxStack("all");
    setPage(1);
  };

  const quickPinRow = async (e: React.MouseEvent, row: ToolboxRow) => {
    e.stopPropagation();
    try {
      if (row.source === "hub") {
        await ipc.hubSave({ ...row.hub, pinned: !row.hub.pinned });
      } else {
        await ipc.vaultSkillSave({ ...row.item, pinned: !row.item.pinned });
      }
      onChanged();
      onToast({ text: !row.pinned ? `Pinned "${row.name}" upfront.` : `Moved "${row.name}" to on-demand.` });
    } catch (ex) {
      setErr(friendlyError(ex));
    }
  };

  const quickCopyMcp = async (e: React.MouseEvent, row: ToolboxRow) => {
    e.stopPropagation();
    const call = row.source === "hub" ? `hub_get("${row.hub.slug}")` : mcpCallFor(row.item);
    try {
      await navigator.clipboard.writeText(call);
      onToast({ text: `Copied ${call} to clipboard.` });
    } catch {
      onToast({ text: call });
    }
  };

  const createNewPlaybook = async () => {
    if (!createAction || createAction === "memory") return;
    if (!newName.trim() || !newBody.trim()) {
      setErr("Provide a slug name and instructions body.");
      return;
    }
    setNewBusy(true);
    setErr("");
    try {
      const saved = await ipc.vaultSkillSave({
        kind: createAction,
        name: newName.trim().toLowerCase().replace(/\s+/g, "-"),
        description: newDesc.trim() || `${kindLabel(createAction)} for ${newStack}`,
        body: newBody,
        category: newStack,
        origin: "user",
      });
      setCreateAction(null);
      setNewName("");
      setNewDesc("");
      setNewBody("");
      onChanged();
      setSelectedId(`skill:${saved.kind}:${saved.name}`);
      onToast({ text: `Created ${kindLabel(saved.kind).toLowerCase()} "${saved.name}".` });
    } catch (ex) {
      setErr(friendlyError(ex));
    } finally {
      setNewBusy(false);
    }
  };

  const creatingPlaybook = createAction === "skills" || createAction === "agents" || createAction === "commands";

  return (
    <div className="flex-1 min-h-0 flex relative overflow-hidden">
      {/* Main Scrollable Table Pane */}
      <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-4">
        {err && (
          <div role="alert" className="p-2.5 rounded-lg text-xs error-box flex items-center justify-between gap-2">
            <span>{err}</span>
            <button type="button" className="underline" onClick={() => setErr("")}>Dismiss</button>
          </div>
        )}

        {/* Single Compact Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[14rem]">
            <input
              type="text"
              aria-label="Search toolbox capabilities"
              placeholder="Search skills, /commands, agents, toolkits, or sub-items…"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border bg-transparent outline-none text-xs"
              style={{ borderColor: "var(--border-strong)" }}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
            <span className="absolute left-2.5 top-2 pointer-events-none" style={dim}>
              <Icon name="search" size={13} />
            </span>
          </div>

          <div className="inline-flex rounded-lg border p-0.5 text-xs" style={{ ...border, background: "var(--bg-side)" }}>
            {(
              [
                ["all", "All"],
                ["playbooks", "Playbooks"],
                ["toolkits", "Toolkits"],
                ["recipes", "Recipes"],
              ] as [ToolboxTypeFilter, string][]
            ).map(([id, label]) => {
              const active = typeFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  className="px-2.5 py-1 rounded-md"
                  style={{
                    background: active ? "var(--bg-surface-2)" : undefined,
                    color: active ? "var(--fg)" : "var(--fg-dim)",
                    fontWeight: active ? 600 : 400,
                  }}
                  onClick={() => {
                    setTypeFilter(id);
                    if (toolboxStack === "recipes" && id !== "recipes") setToolboxStack("all");
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {hasFilters && (
            <button
              type="button"
              className="px-2.5 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)]"
              style={{ borderColor: "var(--border-strong)", color: "var(--mint)" }}
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}

          <select
            aria-label="Sort capabilities"
            className="px-2.5 py-1.5 rounded-lg border bg-transparent text-xs"
            style={border}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ToolboxSort)}
          >
            <option value="upfront">Sort: Upfront first</option>
            <option value="name">Sort: Name A–Z</option>
            <option value="updated">Sort: Recently updated</option>
          </select>

          <div ref={overflowRef} className="relative">
            <button
              type="button"
              aria-label="Toolbox maintenance menu"
              aria-expanded={overflowOpen}
              className="px-2.5 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)]"
              style={border}
              onClick={() => setOverflowOpen((v) => !v)}
            >
              <Icon name="moreHorizontal" size={14} />
            </button>
            {overflowOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-60 rounded-lg border shadow-xl py-1 z-30 text-xs"
                style={{ background: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={aiBusy || hubItems.length === 0}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  onClick={async () => {
                    setOverflowOpen(false);
                    setAiBusy(true);
                    try {
                      const prop = await ipc.hubAiOrganize();
                      setAiProposal(prop);
                      setSelectedStackSlugs(Object.fromEntries(prop.stack_changes.map((s) => [s.slug, true])));
                      setSelectedRecipeSlugs(Object.fromEntries(prop.recipes.map((r) => [r.slug, true])));
                      if (prop.stack_changes.length === 0 && prop.recipes.length === 0) {
                        onToast({ text: "Toolbox stacks & recipes already look clean." });
                      }
                    } catch (ex) {
                      setErr(friendlyError(ex));
                    } finally {
                      setAiBusy(false);
                    }
                  }}
                >
                  {aiBusy ? "Planning with AI…" : "AI Organize & Recipes"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={reindexing || hubItems.length === 0}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  onClick={async () => {
                    setOverflowOpen(false);
                    setReindexing(true);
                    try {
                      const updated = await ipc.hubReindexAll(false);
                      onChanged();
                      onToast({ text: `Re-indexed ${updated.length} toolkit(s) offline.` });
                    } catch (ex) {
                      setErr(friendlyError(ex));
                    } finally {
                      setReindexing(false);
                    }
                  }}
                >
                  {reindexing ? "Re-indexing…" : "Re-index files offline"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={synthBusy}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  onClick={async () => {
                    setOverflowOpen(false);
                    setSynthBusy(true);
                    try {
                      const res = await ipc.skillsSynthesize();
                      setSynthProposals(res.proposals);
                      if (res.proposals.length === 0) {
                        onToast({ text: "No new skills proposed from recent memories yet." });
                      }
                    } catch (ex) {
                      setErr(friendlyError(ex));
                    } finally {
                      setSynthBusy(false);
                    }
                  }}
                >
                  {synthBusy ? "Synthesizing…" : "Synthesize skills from memory"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                  onClick={async () => {
                    setOverflowOpen(false);
                    try {
                      await ipc.hubBootstrapRecipes();
                      await loadRecipes();
                      onToast({ text: "Bootstrapped recommended workflow recipes." });
                    } catch (ex) {
                      setErr(friendlyError(ex));
                    }
                  }}
                >
                  Bootstrap Workflow Recipes
                </button>
                <div className="my-1 border-t" style={border} />
                <button
                  type="button"
                  role="menuitem"
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                  onClick={() => {
                    setOverflowOpen(false);
                    setCreateAction("skills");
                  }}
                >
                  New Vault Skill
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                  onClick={() => {
                    setOverflowOpen(false);
                    setCreateAction("commands");
                  }}
                >
                  New /Command
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)]"
                  onClick={() => {
                    setOverflowOpen(false);
                    setCreateAction("agents");
                  }}
                >
                  New Agent Persona
                </button>
              </div>
            )}
          </div>
        </div>

        {/* AI Organization Proposal Card */}
        {aiProposal && (aiProposal.stack_changes.length > 0 || aiProposal.recipes.length > 0) && (
          <div className="ui-card p-3.5 space-y-2.5 text-xs" style={{ background: "var(--bg-side)", borderColor: "var(--accent)" }}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-sm">AI Organization &amp; Recipe Proposal</span>
              <span className="px-1.5 py-0.5 rounded font-mono" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
                {aiProposal.provider} · {aiProposal.model}
              </span>
              <button type="button" className="ml-auto underline" style={dim} onClick={() => setAiProposal(null)}>Dismiss</button>
            </div>
            {aiProposal.stack_changes.map((ch) => (
              <label key={ch.slug} className="flex items-start gap-2 rounded-lg border p-2 cursor-pointer" style={{ ...border, background: "var(--bg)" }}>
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={!!selectedStackSlugs[ch.slug]}
                  onChange={(e) => setSelectedStackSlugs((p) => ({ ...p, [ch.slug]: e.target.checked }))}
                />
                <span className="flex-1">
                  <span className="font-mono font-medium">{ch.slug}</span>: <span style={dim}>{ch.current_stack}</span> →{" "}
                  <strong style={{ color: "var(--accent)" }}>{ch.proposed_stack}</strong>
                  {ch.reason ? <span className="block mt-0.5" style={dim}>{ch.reason}</span> : null}
                </span>
              </label>
            ))}
            {aiProposal.recipes.map((rec) => (
              <label key={rec.slug} className="flex items-start gap-2 rounded-lg border p-2 cursor-pointer" style={{ ...border, background: "var(--bg)" }}>
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={!!selectedRecipeSlugs[rec.slug]}
                  onChange={(e) => setSelectedRecipeSlugs((p) => ({ ...p, [rec.slug]: e.target.checked }))}
                />
                <span className="flex-1">
                  <strong>{rec.name}</strong> <span style={dim}>({rec.stack})</span>
                  <span className="block" style={dim}>{rec.description}</span>
                </span>
              </label>
            ))}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={aiApplying}
                className="px-3 py-1.5 rounded-lg text-on-accent font-medium disabled:opacity-50"
                style={{ background: "var(--accent)" }}
                onClick={async () => {
                  setAiApplying(true);
                  try {
                    const stacksToApply = aiProposal.stack_changes.filter((s) => selectedStackSlugs[s.slug]);
                    const recipesToApply = aiProposal.recipes.filter((r) => selectedRecipeSlugs[r.slug]);
                    const [sCount, rCount] = await ipc.hubApplyAiOrganize(stacksToApply, recipesToApply);
                    setAiProposal(null);
                    await loadRecipes();
                    onChanged();
                    onToast({ text: `Applied ${sCount} stack update(s) and ${rCount} recipe(s).` });
                  } catch (ex) {
                    setErr(friendlyError(ex));
                  } finally {
                    setAiApplying(false);
                  }
                }}
              >
                {aiApplying ? "Applying…" : "Apply Selected"}
              </button>
              <button type="button" className="px-3 py-1.5 rounded-lg border" style={border} onClick={() => setAiProposal(null)}>Cancel</button>
            </div>
          </div>
        )}

        {/* Synthesized Skill Proposals */}
        {synthProposals.length > 0 && (
          <div className="ui-card p-3.5 space-y-2.5 text-xs" style={{ background: "var(--bg-side)", borderColor: "var(--mint)" }}>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm">Synthesized Skill Proposals ({synthProposals.length})</span>
              <button type="button" className="underline" style={dim} onClick={() => setSynthProposals([])}>Dismiss</button>
            </div>
            {synthProposals.map((sp) => (
              <div key={sp.name} className="rounded-lg border p-2.5 flex items-start justify-between gap-3" style={{ ...border, background: "var(--bg)" }}>
                <div className="min-w-0">
                  <div className="font-mono font-semibold">{sp.name} <span style={dim}>({sp.action})</span></div>
                  <div style={dim}>{sp.description}</div>
                </div>
                <button
                  type="button"
                  className="px-2.5 py-1 rounded-lg text-on-accent shrink-0"
                  style={{ background: "var(--accent)" }}
                  onClick={async () => {
                    try {
                      await ipc.vaultSkillSave({
                        kind: "skills",
                        name: sp.name,
                        description: sp.description,
                        body: sp.body,
                        tags: sp.tags,
                        origin: "synthesized",
                      });
                      setSynthProposals((list) => list.filter((x) => x.name !== sp.name));
                      onChanged();
                      onToast({ text: `Saved synthesized skill "${sp.name}".` });
                    } catch (ex) {
                      setErr(friendlyError(ex));
                    }
                  }}
                >
                  Save Skill
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Collapsible Workflow Recipes Strip */}
        {visibleRecipes.length > 0 && (typeFilter === "all" || typeFilter === "recipes" || toolboxStack === "recipes") && (
          <div className="ui-card overflow-hidden">
            <button
              type="button"
              className="w-full px-4 py-2.5 flex items-center justify-between text-xs"
              style={{ background: "var(--bg-surface-2)" }}
              onClick={() => setRecipesOpen((v) => !v)}
            >
              <span className="font-semibold">
                Workflow Recipes ({visibleRecipes.length})
                <span className="font-normal ml-2" style={dim}>Auto-matched multi-tool pipelines</span>
              </span>
              <span style={dim}>{recipesOpen ? "Hide" : "Show"}</span>
            </button>
            {recipesOpen && (
              <div className="p-3 grid grid-cols-1 xl:grid-cols-2 gap-2.5 border-t" style={border}>
                {visibleRecipes.map((rec) => (
                  <div
                    key={rec.slug}
                    className="rounded-lg border p-3 space-y-1.5 text-xs"
                    style={{ ...border, background: "var(--bg-surface-2)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{rec.name}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-full" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                          {rec.stack}
                        </span>
                        <button
                          type="button"
                          title={`Delete recipe ${rec.name}`}
                          aria-label={`Delete recipe ${rec.name}`}
                          className="p-1 rounded hover:bg-[var(--bg-hover)]"
                          style={dim}
                          onClick={async () => {
                            if (
                              await askConfirm({
                                title: `Delete recipe "${rec.name}"?`,
                                confirmLabel: "Delete",
                                danger: true,
                              })
                            ) {
                              await ipc.hubRecipeDelete(rec.slug);
                              void loadRecipes();
                              onToast({ text: `Deleted recipe "${rec.name}".` });
                            }
                          }}
                        >
                          <Icon name="x" size={12} />
                        </button>
                      </div>
                    </div>
                    <p style={dim}>{rec.description}</p>
                    <div className="flex flex-wrap items-center gap-1 font-mono pt-0.5">
                      {rec.steps.map((st, idx) => {
                        const target = parseRecipeTarget(st.resource);
                        return (
                          <span key={`${st.resource}-${idx}`} className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              className="px-1.5 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
                              style={border}
                              onClick={() => {
                                if (target.kind === "hub") {
                                  setSelectedId(`hub:${target.id}`);
                                } else {
                                  const kindDir = target.kind === "command" ? "commands" : target.kind === "agent" ? "agents" : "skills";
                                  setSelectedId(`skill:${kindDir}:${target.id}`);
                                }
                              }}
                            >
                              {st.resource}
                            </button>
                            {idx < rec.steps.length - 1 && <span style={dim}>→</span>}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Unified Paginated Capability Table */}
        {typeFilter !== "recipes" && toolboxStack !== "recipes" && (
          <div className="ui-card overflow-hidden">
            <div
              className="grid grid-cols-12 gap-3 px-4 py-2.5 border-b text-xs font-medium"
              style={{ ...border, color: "var(--fg-dim)" }}
            >
              <div className="col-span-5">Capability</div>
              <div className="col-span-2">Type</div>
              <div className="col-span-2">Stack</div>
              <div className="col-span-2">Coverage</div>
              <div className="col-span-1 text-right">Actions</div>
            </div>

            {paged.items.length === 0 ? (
              <div className="p-8 text-center space-y-3 text-xs">
                <div className="font-semibold text-sm">
                  {hasFilters ? "No matching capabilities" : "Your Toolbox is empty"}
                </div>
                <p style={dim}>
                  {hasFilters
                    ? "Try clearing active filters or searching another term."
                    : "Drop a GitHub repository, link list, or local folder to populate your stacks automatically."}
                </p>
                <div className="flex justify-center gap-2">
                  {hasFilters && (
                    <button
                      type="button"
                      className="px-3 py-1.5 rounded-lg border hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: "var(--border-strong)" }}
                      onClick={clearFilters}
                    >
                      Clear filters
                    </button>
                  )}
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-lg font-medium text-on-accent"
                    style={{ background: "var(--accent)" }}
                    onClick={() => setIngestModalOpen(true)}
                  >
                    + Add repo / link
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y" style={border}>
                {paged.items.map((row) => {
                  const isSel = selectedRow?.id === row.id;
                  return (
                    <div
                      key={row.id}
                      role="button"
                      tabIndex={0}
                      className="group grid grid-cols-12 gap-3 px-4 py-2.5 items-center text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                      style={{
                        ...border,
                        borderLeft: row.pinned ? "3px solid var(--mint)" : "3px solid transparent",
                        background: isSel ? "var(--accent-soft)" : undefined,
                      }}
                      onClick={() => {
                        setCreateAction(null);
                        setDrawerTab("overview");
                        setSelectedId(row.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setCreateAction(null);
                          setDrawerTab("overview");
                          setSelectedId(row.id);
                        }
                      }}
                    >
                      <div className="col-span-5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm truncate">{row.name}</span>
                          {row.pinned && (
                            <span className="px-1.5 py-0.5 rounded shrink-0" style={{ background: "var(--mint-bg)", color: "var(--mint)" }}>
                              Upfront
                            </span>
                          )}
                        </div>
                        <div className="truncate mt-0.5" style={dim}>{row.description || "No description"}</div>
                      </div>
                      <div className="col-span-2 truncate" style={dim}>{row.typeLabel}</div>
                      <div className="col-span-2 truncate" style={dim}>{row.stack}</div>
                      <div
                        className="col-span-2 font-mono truncate pr-num"
                        style={{ color: row.source === "hub" ? "var(--mint)" : "var(--fg-dim)" }}
                      >
                        {row.coverage}
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <div className="row-actions flex items-center gap-1" style={isSel ? { opacity: 1 } : undefined}>
                          <button
                            type="button"
                            title={row.pinned ? "Unpin upfront" : "Pin upfront"}
                            aria-label={row.pinned ? `Unpin ${row.name}` : `Pin ${row.name}`}
                            className="p-1.5 rounded border hover:bg-[var(--bg-hover)]"
                            style={{ ...border, color: row.pinned ? "var(--mint)" : "var(--fg-dim)" }}
                            onClick={(e) => void quickPinRow(e, row)}
                          >
                            <Icon name="pin" size={12} filled={row.pinned} />
                          </button>
                          <button
                            type="button"
                            title="Copy MCP call"
                            aria-label={`Copy MCP call for ${row.name}`}
                            className="p-1.5 rounded border hover:bg-[var(--bg-hover)]"
                            style={{ ...border, color: "var(--fg-dim)" }}
                            onClick={(e) => void quickCopyMcp(e, row)}
                          >
                            <Icon name="copy" size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Numbered Pagination Footer */}
            {allRows.length > 0 && (
              <div
                className="px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{ ...border, background: "var(--bg-surface-2)" }}
              >
                <span style={dim}>
                  Total <strong className="pr-num" style={{ color: "var(--fg)" }}>{allRows.length}</strong> items · Showing{" "}
                  {(paged.page - 1) * 25 + 1}–{(paged.page - 1) * 25 + paged.items.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={paged.page <= 1}
                    className="px-2.5 py-1 rounded border disabled:opacity-40 hover:bg-[var(--bg-hover)]"
                    style={border}
                    onClick={() => setPage(paged.page - 1)}
                  >
                    ‹
                  </button>
                  {Array.from({ length: paged.totalPages }).map((_, idx) => {
                    const p = idx + 1;
                    const active = p === paged.page;
                    return (
                      <button
                        key={p}
                        type="button"
                        className="px-2.5 py-1 rounded border pr-num"
                        style={{
                          borderColor: active ? "var(--rail-active-bg)" : "var(--border)",
                          background: active ? "var(--rail-active-bg)" : undefined,
                          color: active ? "var(--rail-active-fg)" : "var(--fg)",
                          fontWeight: active ? 600 : 400,
                        }}
                        onClick={() => setPage(p)}
                      >
                        {p}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={paged.page >= paged.totalPages}
                    className="px-2.5 py-1 rounded border disabled:opacity-40 hover:bg-[var(--bg-hover)]"
                    style={border}
                    onClick={() => setPage(paged.page + 1)}
                  >
                    ›
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Closed-by-Default Slide-Over Inspector Drawer */}
      <InspectorDrawer
        open={creatingPlaybook || !!selectedRow}
        label={creatingPlaybook ? `New ${kindLabel(createAction)}` : selectedRow ? `${selectedRow.name} Inspector` : "Inspector"}
        badge={creatingPlaybook ? `New ${kindLabel(createAction)}` : selectedRow?.typeLabel}
        onClose={() => {
          if (creatingPlaybook) setCreateAction(null);
          else setSelectedId(null);
        }}
        onPrev={!creatingPlaybook && selectedRow ? () => selectedIndex > 0 && setSelectedId(allRows[selectedIndex - 1].id) : undefined}
        onNext={!creatingPlaybook && selectedRow ? () => selectedIndex >= 0 && selectedIndex < allRows.length - 1 && setSelectedId(allRows[selectedIndex + 1].id) : undefined}
        hasPrev={!creatingPlaybook && selectedIndex > 0}
        hasNext={!creatingPlaybook && selectedIndex >= 0 && selectedIndex < allRows.length - 1}
        headerCard={
          !creatingPlaybook && selectedRow ? (
            <div className="rounded-lg border p-3 space-y-1.5" style={{ borderColor: "var(--border-strong)", background: "var(--bg-surface-2)" }}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold" style={{ color: selectedRow.pinned ? "var(--mint)" : "var(--fg)" }}>
                  {selectedRow.pinned ? "● ACTIVE UPFRONT" : "○ ON DEMAND"}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: "var(--border-strong)" }}
                    onClick={(e) => void quickPinRow(e, selectedRow)}
                  >
                    {selectedRow.pinned ? "Unpin" : "Pin upfront"}
                  </button>
                  {selectedRow.source === "hub" && (
                    <button
                      type="button"
                      className="px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: "var(--border-strong)" }}
                      onClick={async () => {
                        try {
                          await ipc.hubSync(selectedRow.hub.slug);
                          onChanged();
                          onToast({ text: `Synced "${selectedRow.name}".` });
                        } catch (ex) {
                          setErr(friendlyError(ex));
                        }
                      }}
                    >
                      Sync
                    </button>
                  )}
                </div>
              </div>
              <div className="text-sm font-semibold truncate">{selectedRow.name}</div>
              <div className="font-mono" style={{ color: "var(--mint)" }}>{selectedRow.coverage}</div>
            </div>
          ) : undefined
        }
        headerExtra={
          !creatingPlaybook && selectedRow?.source === "hub" ? (
            <div className="flex items-center gap-2 text-xs">
              <select
                aria-label="Toolkit stack"
                className="flex-1 px-2 py-1 rounded border bg-transparent"
                style={border}
                value={selectedRow.hub.stack}
                onChange={async (e) => {
                  const nextStack = e.target.value;
                  try {
                    await ipc.hubSave({ ...selectedRow.hub, stack: nextStack, stack_locked: true });
                    onChanged();
                    onToast({ text: `Moved "${selectedRow.name}" to ${nextStack} (locked).` });
                  } catch (ex) {
                    setErr(friendlyError(ex));
                  }
                }}
              >
                {Array.from(new Set([...DEFAULT_HUB_STACKS, selectedRow.hub.stack])).map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
              <button
                type="button"
                title={selectedRow.hub.stack_locked ? "Unlock stack so AI Organize can move it" : "Lock stack"}
                className="px-2.5 py-1 rounded border inline-flex items-center gap-1 hover:bg-[var(--bg-hover)]"
                style={{ ...border, color: selectedRow.hub.stack_locked ? "var(--mint)" : "var(--fg-dim)" }}
                onClick={async () => {
                  try {
                    await ipc.hubSave({ ...selectedRow.hub, stack_locked: !selectedRow.hub.stack_locked });
                    onChanged();
                  } catch (ex) {
                    setErr(friendlyError(ex));
                  }
                }}
              >
                <Icon name={selectedRow.hub.stack_locked ? "lock" : "unlock"} size={12} />
                <span>{selectedRow.hub.stack_locked ? "Locked" : "Auto"}</span>
              </button>
            </div>
          ) : undefined
        }
        tabs={
          creatingPlaybook
            ? undefined
            : selectedRow?.source === "hub"
              ? [
                  { id: "overview", label: "Overview & Taste" },
                  { id: "second", label: `Sub-items (${selectedRow.hub.subitems.length})` },
                  { id: "mcp", label: "MCP Call" },
                ]
              : selectedRow
                ? [
                    { id: "overview", label: "Instructions" },
                    { id: "second", label: "Metadata & Links" },
                    { id: "mcp", label: "MCP Call" },
                  ]
                : undefined
        }
        activeTab={drawerTab}
        onTabChange={(id) => setDrawerTab(id as "overview" | "second" | "mcp")}
      >
        {creatingPlaybook ? (
          <div className="space-y-3">
            <label className="block" style={dim}>
              Slug name
              <input
                autoFocus
                className={field + " mt-1 font-mono"}
                style={{ borderColor: "var(--border-strong)" }}
                placeholder={createAction === "commands" ? "e.g. release-check" : "e.g. mobile-ui-craft"}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label className="block" style={dim}>
              Stack / Category
              <select className={field + " mt-1"} style={border} value={newStack} onChange={(e) => setNewStack(e.target.value)}>
                {DEFAULT_HUB_STACKS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="block" style={dim}>
              Short description
              <input
                className={field + " mt-1"}
                style={border}
                placeholder="When should an AI load this?"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </label>
            <label className="block" style={dim}>
              Instructions (Markdown)
              <textarea
                rows={10}
                className={field + " mt-1 font-mono"}
                style={{ borderColor: "var(--border-strong)" }}
                placeholder="# Steps..."
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={newBusy}
                className="px-3.5 py-1.5 rounded-lg font-semibold text-on-accent disabled:opacity-40"
                style={{ background: "var(--accent)" }}
                onClick={() => void createNewPlaybook()}
              >
                {newBusy ? "Saving…" : `Create ${kindLabel(createAction)}`}
              </button>
              <button type="button" className="px-3 py-1.5 rounded-lg border" style={border} onClick={() => setCreateAction(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : selectedRow?.source === "hub" ? (
          <HubInspectorBody
            key={selectedRow.id}
            res={selectedRow.hub}
            savedMemories={savedMemories}
            tab={drawerTab}
            onOpenMemory={onOpenMemory}
            onDone={(msg) => {
              onChanged();
              if (msg.startsWith("Removed")) setSelectedId(null);
              onToast({ text: msg });
            }}
            onError={(msg) => setErr(msg)}
          />
        ) : selectedRow?.source === "skill" ? (
          <SkillInspectorBody
            key={selectedRow.id}
            item={selectedRow.item}
            savedMemories={savedMemories}
            tab={drawerTab}
            onOpenMemory={onOpenMemory}
            onDone={(msg, nextSel) => {
              onChanged();
              if (nextSel) setSelectedId(nextSel);
              else if (msg.startsWith("Removed")) setSelectedId(null);
              onToast({ text: msg });
            }}
            onError={(msg) => setErr(msg)}
          />
        ) : null}
      </InspectorDrawer>
    </div>
  );
}
