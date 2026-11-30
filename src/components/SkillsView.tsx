import { useCallback, useEffect, useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { askConfirm } from "../lib/dialogs";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { counts as importCounts, inView, selectedByDefault, statusBadge, statusOf, type ImportView, type Tone } from "../lib/importStatus";
import { formatOrigin, memoryTitle, parseTags } from "../lib/memory";
import { Icon } from "./icons";
import {
  DEFAULT_CATEGORIES,
  categoryCounts,
  groupSkillsByCategory,
  kindLabel,
  kindSingular,
  matchesSkillQuery,
  mcpCallFor,
  sortSkills,
  synthesizedGrowthStats,
  type SkillSort,
} from "../lib/skills";
import { normalizeStackName } from "../lib/toolbox";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const primary = "px-3 py-1 rounded text-on-accent text-sm";
const secondary = "px-3 py-1 rounded border text-sm";

type Toast = { text: string; undo?: () => Promise<void> };
type KindFilter = "all" | ipc.LibraryKind;

function slugHint(name: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(name.trim());
}

const TONE_STYLE: Record<Tone, React.CSSProperties> = {
  success: { background: "var(--success-bg)", color: "var(--success)" },
  accent: { background: "var(--accent-soft)", color: "var(--accent)" },
  warn: { background: "var(--warn-bg)", color: "var(--warn)" },
  dim: { background: "var(--bg-hover)", color: "var(--fg-dim)" },
};

function shortRepoLabel(repo: string): string {
  return repo
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "");
}

function ProposalCard({
  proposal,
  savedMemories,
  onOpenMemory,
  onApprove,
  onDismiss,
}: {
  proposal: ipc.SkillProposal;
  savedMemories: ipc.Memory[];
  onOpenMemory: (slug: string) => void;
  onApprove: (edited: { name: string; description: string; body: string; tags: string[]; sourceSlugs: string[]; action: "new" | "update" }) => Promise<void>;
  onDismiss: () => void;
}) {
  const [name, setName] = useState(proposal.name);
  const [description, setDescription] = useState(proposal.description);
  const [body, setBody] = useState(proposal.body);
  const [tagText, setTagText] = useState(proposal.tags.join(", "));
  const [showDiff, setShowDiff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const approve = async () => {
    const clean = name.trim().toLowerCase().replace(/\s+/g, "-");
    if (!slugHint(clean)) {
      setErr("Name must be lowercase letters, digits, or dashes.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await onApprove({
        name: clean,
        description,
        body,
        tags: parseTags(tagText),
        sourceSlugs: proposal.source_slugs,
        action: proposal.action,
      });
    } catch (e) {
      setErr(friendlyError(e));
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border p-3 space-y-2.5 text-sm" style={{ ...border, background: "var(--bg)" }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-semibold">{name}</span>
        <span
          className="text-[11px] px-1.5 py-0.5 rounded font-medium"
          style={
            proposal.action === "update"
              ? { background: "var(--warn-bg)", color: "var(--warn)" }
              : { background: "var(--accent-soft)", color: "var(--accent)" }
          }
        >
          {proposal.action === "update" ? "Refines existing skill" : "New skill proposal"}
        </span>
        {proposal.existing_body && (
          <button type="button" className="text-xs underline ml-auto" style={{ color: "var(--accent)" }} onClick={() => setShowDiff((s) => !s)}>
            {showDiff ? "Hide current version" : "Compare with current"}
          </button>
        )}
      </div>
      {proposal.rationale && <p className="text-xs" style={dim}>{proposal.rationale}</p>}
      {err && <div className="p-2 rounded text-xs error-box">{err}</div>}
      {showDiff && proposal.existing_body && (
        <div className="p-2 rounded border text-xs" style={{ ...border, background: "var(--bg-side)" }}>
          <div className="font-medium mb-1">Current instructions in vault</div>
          <pre className="whitespace-pre-wrap overflow-x-auto max-h-40">{proposal.existing_body}</pre>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="text-xs" style={dim}>Skill slug
          <input className={field + " mt-0.5 font-mono"} style={border} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-xs" style={dim}>Tags (comma separated)
          <input className={field + " mt-0.5"} style={border} value={tagText} onChange={(e) => setTagText(e.target.value)} />
        </label>
      </div>
      <label className="block text-xs" style={dim}>When to use (description)
        <input className={field + " mt-0.5"} style={border} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="block text-xs" style={dim}>Instructions (markdown)
        <textarea className={field + " mt-0.5 font-mono text-xs"} style={border} rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      {proposal.source_slugs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span style={dim}>Grounded in:</span>
          {proposal.source_slugs.map((slug, idx) => {
            const mem = savedMemories.find((m) => m.slug === slug);
            const label = mem ? memoryTitle(mem) : (proposal.source_names[idx] ?? slug);
            return (
              <button
                key={slug}
                type="button"
                className="px-2 py-0.5 rounded border hover:bg-[var(--bg-hover)] text-xs"
                style={border}
                onClick={() => onOpenMemory(slug)}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex gap-2 pt-1">
        <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={approve}>
          {busy ? "Saving…" : proposal.action === "update" ? "Approve & Update Skill" : "Approve & Save Skill"}
        </button>
        <button type="button" className="px-3 py-1 text-sm ml-auto" style={dim} disabled={busy} onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}

function SkillCard({
  item,
  existingNames,
  savedMemories,
  open,
  bulkMode,
  selected,
  checkingUpdate,
  onSelectChange,
  onToggle,
  onOpenMemory,
  onCheckUpdate,
  onDone,
  onError,
}: {
  item: ipc.LibraryItem;
  existingNames: Set<string>;
  savedMemories: ipc.Memory[];
  open: boolean;
  bulkMode: boolean;
  selected: boolean;
  checkingUpdate: boolean;
  onSelectChange: (checked: boolean) => void;
  onToggle: () => void;
  onOpenMemory: (slug: string) => void;
  onCheckUpdate: (item: ipc.LibraryItem) => void;
  onDone: (msg: string, focusKey?: string | null) => void;
  onError: (msg: string) => void;
}) {
  const [editName, setEditName] = useState(item.name);
  const [description, setDescription] = useState(item.description);
  const [body, setBody] = useState(item.body);
  const [category, setCategory] = useState(item.category);
  const [pinned, setPinned] = useState(item.pinned);
  const [inSynthFolder, setInSynthFolder] = useState(item.synthesized);
  const [tagText, setTagText] = useState(item.tags.join(", "));
  const [toolsText, setToolsText] = useState(item.tools.join(", "));
  const [model, setModel] = useState(item.model);
  const [argHint, setArgHint] = useState(item.argument_hint ?? "");
  const hasTools = item.kind !== "skills";
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const isVault = item.source === "vault";
  const resolvedOrigin =
    item.kind === "skills"
      ? inSynthFolder
        ? "synthesized"
        : item.origin === "synthesized"
          ? "user"
          : item.origin || "user"
      : item.origin || "user";
  const mcpCall = mcpCallFor(item);
  const linkKey = `${kindSingular(item.kind)}:${item.name}`.toLowerCase();
  const linkedMems = savedMemories.filter((m) => m.linked.some((l) => l.toLowerCase() === linkKey));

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
    if (!isVault || busy) return;
    setBusy(true);
    try {
      await ipc.vaultSkillSave({
        kind: item.kind,
        name: item.name,
        description: item.description,
        body: item.body,
        tags: item.tags,
        tools: item.tools,
        model: item.model,
        origin: item.synthesized ? "synthesized" : item.origin || "user",
        source_repo: item.source_repo,
        source_commit: item.source_commit,
        category: item.category,
        pinned: !item.pinned,
      });
      onDone(!item.pinned ? `Pinned "${item.name}".` : `Unpinned "${item.name}".`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const cleanName = editName.trim().toLowerCase().replace(/\s+/g, "-");
    if (!slugHint(cleanName)) {
      onError("Name must be lowercase letters, digits, or dashes.");
      return;
    }
    if (item.kind === "skills" && cleanName === "synthesized") {
      onError('"synthesized" is reserved for the synthesized skills folder.');
      return;
    }
    setBusy(true);
    try {
      let targetName = item.name;
      if (cleanName !== item.name) {
        await ipc.vaultSkillRename(item.kind, item.name, cleanName);
        targetName = cleanName;
      }
      await ipc.vaultSkillSave({
        kind: item.kind,
        name: targetName,
        description,
        body,
        tags: parseTags(tagText),
        tools: hasTools ? parseTags(toolsText) : [],
        model: hasTools ? model : "",
        argument_hint: item.kind === "commands" ? argHint.trim() : undefined,
        origin: resolvedOrigin,
        source_repo: item.source_repo,
        source_commit: item.source_commit,
        category: category.trim(),
        pinned,
      });
      onDone(
        targetName !== item.name
          ? `Renamed "${item.name}" to "${targetName}" and saved.`
          : `Saved ${kindSingular(item.kind)} "${targetName}".`,
      );
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async () => {
    let copyName = `${item.name}-copy`;
    let n = 2;
    while (existingNames.has(`${item.kind}:${copyName}`)) {
      copyName = `${item.name}-copy-${n}`;
      n += 1;
    }
    setBusy(true);
    try {
      await ipc.vaultSkillSave({
        kind: item.kind,
        name: copyName,
        description: description.trim() || item.description,
        body: body.trim() || item.body,
        tags: parseTags(tagText),
        tools: hasTools ? parseTags(toolsText) : [],
        model: hasTools ? model : "",
        argument_hint: item.kind === "commands" ? argHint.trim() : undefined,
        origin: "user",
        category: category.trim() || item.category,
        pinned: false,
      });
      onDone(`Duplicated as "${copyName}".`, `${item.kind}:${copyName}`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const promoteToVault = async () => {
    setBusy(true);
    try {
      await ipc.vaultSkillSave({
        kind: item.kind,
        name: item.name,
        description: item.description,
        body: item.body,
        tags: item.tags,
        tools: item.tools,
        model: item.model,
        origin: item.origin || "user",
        source_repo: item.source_repo,
        source_commit: item.source_commit,
        category: item.category,
        pinned: false,
      });
      onDone(`Copied "${item.name}" into your Vault Skills Bank.`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const ok = await askConfirm({
      title: `Remove "${item.name}" from vault?`,
      message: "It moves to the vault's _trash folder, so it can be recovered.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await ipc.vaultSkillDelete(item.kind, item.name);
      onDone(`Removed "${item.name}" (kept in _trash).`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="ui-card mb-2"
      style={{
        borderLeft: item.pinned
          ? "3px solid var(--accent)"
          : item.synthesized
            ? "2px solid var(--accent)"
            : undefined,
      }}
    >
      <div className="flex items-start gap-2 px-3 py-2">
        {bulkMode && isVault && (
          <input
            type="checkbox"
            className="mt-1.5 shrink-0"
            aria-label={`Select ${item.name}`}
            checked={selected}
            onChange={(e) => onSelectChange(e.target.checked)}
          />
        )}
        <button type="button" className="flex-1 min-w-0 text-left" aria-expanded={open} onClick={onToggle}>
          <div className="flex items-center gap-1.5 flex-wrap">
            {item.pinned && (
              <span className="inline-flex" style={{ color: "var(--accent)" }} title="Pinned — prioritized in MCP briefings" aria-label="Pinned">
                <Icon name="pin" size={13} filled />
              </span>
            )}
            <span className="font-medium font-mono text-sm">{item.name}</span>
            <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
              {kindLabel(item.kind)}
            </span>
            {item.synthesized && (
              <span
                className="text-[11px] px-1.5 py-0.5 rounded font-medium"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                title={`Stored in skills/synthesized/ · Revision ${Math.max(1, item.revision || 1)}`}
              >
                <span className="inline-flex items-center gap-1"><Icon name="merge" size={11} />Synthesized · v{Math.max(1, item.revision || 1)}</span>
              </span>
            )}
            <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
              {item.category || "General"}
            </span>
            {!isVault && (
              <span className="text-[11px] px-1.5 py-0.5 rounded border" style={{ ...border, color: "var(--fg-dim)" }}>
                Workspace
              </span>
            )}
            {item.source_repo && (
              <span className="text-[11px] px-1.5 py-0.5 rounded border font-mono" style={{ ...border, color: "var(--fg-dim)" }}>
                {shortRepoLabel(item.source_repo)}{item.source_commit ? `@${item.source_commit}` : ""}
              </span>
            )}
            {linkedMems.length > 0 && (
              <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
                {linkedMems.length} linked
              </span>
            )}
          </div>
          <div className="text-xs mt-0.5 line-clamp-2" style={dim}>
            {item.description}
          </div>
        </button>
        <div className="flex items-center gap-1 shrink-0">
          {isVault && (
            <button
              type="button"
              className="p-1.5 rounded hover:bg-[var(--bg-hover)]"
              style={{ color: item.pinned ? "var(--accent)" : "var(--fg-dim)" }}
              title={item.pinned ? "Unpin skill" : "Pin skill to top"}
              aria-label={item.pinned ? `Unpin ${item.name}` : `Pin ${item.name}`}
              aria-pressed={item.pinned}
              disabled={busy}
              onClick={(e) => void togglePinQuick(e)}
            >
              <Icon name="pin" size={14} filled={item.pinned} />
            </button>
          )}
          <button
            type="button"
            className="text-[11px] font-mono px-2 py-1 rounded border hover:bg-[var(--bg-hover)]"
            style={{ ...border, color: "var(--fg-dim)" }}
            title="Copy MCP call"
            onClick={copyMcp}
          >
            {copied ? "Copied!" : mcpCall}
          </button>
          {isVault && (
            <button
              type="button"
              className="p-1.5 rounded hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--danger)" }}
              title={`Delete ${item.name}`}
              aria-label={`Delete ${item.name}`}
              disabled={busy}
              onClick={(e) => void remove(e)}
            >
              <Icon name="trash" size={14} />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="px-3 pb-3 pt-2 border-t text-sm space-y-2.5" style={border}>
          {isVault ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="text-xs" style={dim}>Name (slug)
                  <input className={field + " mt-0.5 font-mono"} style={border} value={editName} onChange={(e) => setEditName(e.target.value)} />
                </label>
                <label className="text-xs" style={dim}>Category
                  <input
                    className={field + " mt-0.5"}
                    style={border}
                    list="skill-categories"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  />
                </label>
                <label className="flex items-center gap-2 text-xs pt-4 cursor-pointer" style={dim}>
                  <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                  <span>Pin to top &amp; AI briefings</span>
                </label>
              </div>
              <label className="block text-xs" style={dim}>When to use (description)
                <input className={field + " mt-0.5"} style={border} value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
              <label className="block text-xs" style={dim}>Instructions (markdown)
                <textarea className={field + " mt-0.5 font-mono text-xs"} style={border} rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
              </label>
              {item.kind === "skills" && (
                <label className="flex items-center gap-2 text-xs cursor-pointer" style={dim}>
                  <input
                    type="checkbox"
                    checked={inSynthFolder}
                    onChange={(e) => setInSynthFolder(e.target.checked)}
                  />
                  <span>
                    Keep in <span className="font-mono">skills/synthesized/</span> folder
                  </span>
                </label>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="text-xs" style={dim}>Tags (comma separated)
                  <input className={field + " mt-0.5"} style={border} value={tagText} onChange={(e) => setTagText(e.target.value)} />
                </label>
                {hasTools && (
                  <label className="text-xs" style={dim}>{item.kind === "commands" ? "Allowed tools" : "Preferred tools"} (comma separated)
                    <input className={field + " mt-0.5"} style={border} placeholder="Read, Grep, Glob" value={toolsText} onChange={(e) => setToolsText(e.target.value)} />
                  </label>
                )}
              </div>
              {hasTools && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block text-xs" style={dim}>Suggested model (optional)
                    <input className={field + " mt-0.5"} style={border} placeholder="inherit / pro / flash" value={model} onChange={(e) => setModel(e.target.value)} />
                  </label>
                  {item.kind === "commands" && (
                    <label className="block text-xs" style={dim}>Arguments hint (optional)
                      <input className={field + " mt-0.5 font-mono"} style={border} placeholder="[path]" value={argHint} onChange={(e) => setArgHint(e.target.value)} />
                    </label>
                  )}
                </div>
              )}
              {linkedMems.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs pt-0.5">
                  <span style={dim}>Linked memories:</span>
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
              <div className="text-xs" style={dim}>
                <span className="font-mono">{item.path}</span>
                {item.origin ? ` · via ${formatOrigin(item.origin)}` : ""}
                {item.created ? ` · created ${item.created}` : ""}
                {item.updated ? ` · updated ${item.updated}` : ""}
                {` · v${Math.max(1, item.revision || 1)}`}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={() => void save()}>
                  Save
                </button>
                <button type="button" className={secondary} style={border} disabled={busy} onClick={() => void duplicate()}>
                  Duplicate
                </button>
                {item.source_repo && (
                  <button
                    type="button"
                    className={secondary}
                    style={border}
                    disabled={busy || checkingUpdate}
                    onClick={() => onCheckUpdate(item)}
                  >
                    {checkingUpdate ? "Checking…" : "Check update"}
                  </button>
                )}
                <button type="button" className="px-3 py-1 text-sm ml-auto" style={{ color: "var(--danger)" }} disabled={busy} onClick={(e) => void remove(e)}>
                  Delete
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-xs" style={dim}>
                Loaded from notes workspace (<span className="font-mono">{item.path}</span>).
              </div>
              <pre className="p-2.5 rounded border text-xs whitespace-pre-wrap overflow-x-auto" style={{ ...border, background: "var(--bg-side)" }}>
                {item.body}
              </pre>
              <div className="flex gap-2">
                <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={() => void promoteToVault()}>
                  Copy into Vault Skills Bank
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Central Vault Skills & Agents Bank with smart categorization, ordering, and full CRUD. */
export function SkillsView({
  savedMemories,
  focusName,
  embedded = false,
  externalQuery,
  externalCategory,
  externalKind,
  refreshVersion = 0,
  onOpenMemory,
  onMemoriesChanged,
  onToast,
}: {
  savedMemories: ipc.Memory[];
  focusName?: string | null;
  embedded?: boolean;
  externalQuery?: string;
  externalCategory?: string;
  externalKind?: "all" | ipc.LibraryKind;
  refreshVersion?: number;
  onOpenMemory: (slug: string) => void;
  onMemoriesChanged: () => void;
  onToast: (t?: Toast) => void;
}) {
  const [items, setItems] = useState<ipc.LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [sortOrder, setSortOrder] = useState<SkillSort>("pinned-az");
  const [viewMode, setViewMode] = useState<"grouped" | "flat">("grouped");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ Pinned: true, Synthesized: true });
  const [openKeyState, setOpenKeyState] = useState<{ forFocus: string | null; key: string | null } | null>(null);
  const [creatingKind, setCreatingKind] = useState<ipc.LibraryKind | null>(null);

  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newCategory, setNewCategory] = useState("General");
  const [newPinned, setNewPinned] = useState(false);
  const [newSynthesized, setNewSynthesized] = useState(false);
  const [newTags, setNewTags] = useState("");
  const [newTools, setNewTools] = useState("");
  const [newModel, setNewModel] = useState("");
  const [newArgHint, setNewArgHint] = useState("");
  const [saving, setSaving] = useState(false);

  // Bulk management state
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkSelected, setBulkSelected] = useState<Record<string, boolean>>({});
  const [bulkCategory, setBulkCategory] = useState("UI & Design");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkSource, setBulkSource] = useState("");

  // Synthesis state
  const [synthOpen, setSynthOpen] = useState(false);
  const [synthBusy, setSynthBusy] = useState(false);
  const [synthResult, setSynthResult] = useState<ipc.SynthesizeResult | null>(null);

  // Repo / Folder importer state
  const [importOpen, setImportOpen] = useState(false);
  const [importSource, setImportSource] = useState("");
  const [importQuery, setImportQuery] = useState("");
  const [importView, setImportView] = useState<ImportView>("attention");
  const [showAllScanned, setShowAllScanned] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [scanResult, setScanResult] = useState<ipc.ImportScanResult | null>(null);
  const [selectedImport, setSelectedImport] = useState<Record<string, boolean>>({});
  const [importFailures, setImportFailures] = useState<ipc.ImportFailure[]>([]);
  const [checkingKey, setCheckingKey] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(60);

  const matchedFocusKey = focusName
    ? (() => {
        const hit = items.find((i) => i.name === focusName);
        return hit ? `${hit.kind}:${hit.name}` : null;
      })()
    : null;
  const openKey =
    openKeyState && openKeyState.forFocus === (focusName ?? null)
      ? openKeyState.key
      : matchedFocusKey;
  const setOpenKey = (key: string | null) => setOpenKeyState({ forFocus: focusName ?? null, key });

  const load = useCallback(async () => {
    try {
      const list = await ipc.vaultLibraryList();
      setItems(list);
      setErr("");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    ipc
      .vaultLibraryList()
      .then((list) => {
        if (!live) return;
        setItems(list);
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

  const linkCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of savedMemories) {
      for (const lk of m.linked) {
        if (lk.startsWith("skill:") || lk.startsWith("agent:")) {
          const k = lk.toLowerCase();
          map.set(k, (map.get(k) ?? 0) + 1);
        }
      }
    }
    return map;
  }, [savedMemories]);

  const linkCountOf = useCallback(
    (item: ipc.LibraryItem) => linkCountMap.get(`${kindSingular(item.kind)}:${item.name}`.toLowerCase()) ?? 0,
    [linkCountMap],
  );

  const existingNames = useMemo(() => new Set(items.map((i) => `${i.kind}:${i.name}`)), [items]);

  const allCategoryChoices = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const item of items) {
      if (item.category.trim()) set.add(item.category.trim());
    }
    return [...set];
  }, [items]);

  const effectiveKind = embedded ? (externalKind ?? "all") : kindFilter;
  const effectiveCategory = embedded ? (externalCategory ?? "all") : selectedCategory;
  const effectiveQuery = embedded ? (externalQuery ?? "") : query;

  const kindFiltered = useMemo(
    () => items.filter((item) => effectiveKind === "all" || item.kind === effectiveKind),
    [items, effectiveKind],
  );

  const categoriesSummary = useMemo(() => categoryCounts(kindFiltered), [kindFiltered]);
  const pinnedCount = useMemo(() => kindFiltered.filter((i) => i.pinned).length, [kindFiltered]);
  const synthesizedCount = useMemo(() => kindFiltered.filter((i) => i.synthesized).length, [kindFiltered]);
  const synthStats = useMemo(
    () => synthesizedGrowthStats(kindFiltered, linkCountOf),
    [kindFiltered, linkCountOf],
  );

  const sortedFiltered = useMemo(() => {
    const base = kindFiltered.filter((item) => {
      if (effectiveCategory === "active" && !item.pinned && !item.synthesized) return false;
      if (effectiveCategory === "pinned" && !item.pinned) return false;
      if (effectiveCategory === "synthesized" && !item.synthesized) return false;
      if (
        effectiveCategory !== "all" &&
        effectiveCategory !== "active" &&
        effectiveCategory !== "pinned" &&
        effectiveCategory !== "synthesized" &&
        normalizeStackName(item.category) !== normalizeStackName(effectiveCategory)
      ) {
        return false;
      }
      return matchesSkillQuery(item, effectiveQuery);
    });
    return sortSkills(base, sortOrder, linkCountOf);
  }, [kindFiltered, effectiveCategory, effectiveQuery, sortOrder, linkCountOf]);

  const grouped = useMemo(() => groupSkillsByCategory(sortedFiltered), [sortedFiltered]);

  const vaultInView = useMemo(() => sortedFiltered.filter((i) => i.source === "vault"), [sortedFiltered]);
  const importSources = useMemo(() => {
    const n = new Map<string, number>();
    for (const i of items) {
      if (i.source === "vault" && i.source_repo) n.set(i.source_repo, (n.get(i.source_repo) ?? 0) + 1);
    }
    return [...n.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const bulkSelectedTargets = useMemo<[string, string][]>(() => {
    const out: [string, string][] = [];
    for (const item of items) {
      if (item.source === "vault" && bulkSelected[`${item.kind}:${item.name}`]) {
        out.push([item.kind, item.name]);
      }
    }
    return out;
  }, [items, bulkSelected]);

  const runSynthesize = async () => {
    setSynthOpen(true);
    setImportOpen(false);
    setCreatingKind(null);
    setSynthBusy(true);
    setErr("");
    try {
      const res = await ipc.skillsSynthesize();
      setSynthResult(res);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setSynthBusy(false);
    }
  };

  const runScanSource = async (overrideSource?: string) => {
    const src = (overrideSource ?? importSource).trim();
    if (!src) {
      setErr("Enter a Git repository URL or pick a local folder.");
      return;
    }
    setScanBusy(true);
    setErr("");
    setImportFailures([]);
    setImportQuery("");
    setShowAllScanned(false);
    try {
      const res = await ipc.skillsScanSource(src);
      setScanResult(res);
      const nextSel: Record<string, boolean> = {};
      for (const cand of res.items) {
        nextSel[`${cand.kind}:${cand.name}`] = selectedByDefault(cand);
      }
      setSelectedImport(nextSel);
      // a rescan opens on what needs attention; if nothing does, show everything so the list isn't empty
      setImportView(importCounts(res.items).attention > 0 ? "attention" : "all");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setScanBusy(false);
    }
  };

  const importSelected = async () => {
    if (!scanResult) return;
    const keys = scanResult.items
      .map((cand) => `${cand.kind}:${cand.name}`)
      .filter((k) => selectedImport[k]);
    if (keys.length === 0) {
      setErr("Select at least one skill or agent to import.");
      return;
    }
    setImportBusy(true);
    setErr("");
    setImportFailures([]);
    try {
      const res = await ipc.skillsImportSelected(keys);
      if (res.imported.length > 0) {
        await load();
      }
      if (res.failed.length > 0) {
        setImportFailures(res.failed);
        onToast({
          text: `Imported ${res.imported.length} items (${res.failed.length} skipped — see details below).`,
        });
      } else {
        setImportOpen(false);
        setScanResult(null);
        onToast({ text: `Imported ${res.imported.length} ${res.imported.length === 1 ? "item" : "items"} into your Vault Skills Bank.` });
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setImportBusy(false);
    }
  };

  const checkUpdate = async (item: ipc.LibraryItem) => {
    if (!item.source_repo) return;
    const key = `${item.kind}:${item.name}`;
    setCheckingKey(key);
    setErr("");
    try {
      const res = await ipc.skillsScanSource(item.source_repo);
      const match = res.items.find((cand) => cand.kind === item.kind && cand.name === item.name);
      if (!match) {
        onToast({ text: `"${item.name}" was not found in ${shortRepoLabel(item.source_repo)}.` });
        return;
      }
      const st = statusOf(match);
      if (st === "up-to-date" || st === "edited") {
        onToast({ text: `"${item.name}" is up to date (${res.commit || "latest"})${st === "edited" ? "; your edits are kept" : ""}.` });
        return;
      }
      setImportSource(item.source_repo);
      setScanResult(res);
      setImportView("all");
      setImportQuery(item.name);
      setSelectedImport({ [`${match.kind}:${match.name}`]: st === "update" });
      setImportOpen(true);
      setSynthOpen(false);
      onToast({ text: `Update available for "${item.name}" (${res.commit || "new changes"}). Review below to pull.` });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setCheckingKey(null);
    }
  };

  const startCreate = (kind: ipc.LibraryKind) => {
    setCreatingKind(kind);
    setSynthOpen(false);
    setImportOpen(false);
    setNewName("");
    setNewDesc("");
    setNewBody("");
    setNewCategory(
      selectedCategory !== "all" && selectedCategory !== "pinned" && selectedCategory !== "synthesized"
        ? selectedCategory
        : "General",
    );
    setNewPinned(selectedCategory === "pinned");
    setNewSynthesized(kind === "skills" && selectedCategory === "synthesized");
    setNewTags("");
    setNewTools("");
    setNewModel("");
    setNewArgHint("");
    setErr("");
  };

  const submitCreate = async () => {
    if (!creatingKind) return;
    const clean = newName.trim().toLowerCase().replace(/\s+/g, "-");
    if (!slugHint(clean)) {
      setErr("Name must be lowercase letters, digits, or dashes (e.g. mobile-ui-craft).");
      return;
    }
    if (creatingKind === "skills" && clean === "synthesized") {
      setErr('"synthesized" is reserved for the synthesized skills folder.');
      return;
    }
    if (!newDesc.trim()) {
      setErr("Add a one-line description of when to use it.");
      return;
    }
    if (!newBody.trim()) {
      setErr("Add the instructions markdown.");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      await ipc.vaultSkillSave({
        kind: creatingKind,
        name: clean,
        description: newDesc,
        body: newBody,
        tags: parseTags(newTags),
        tools: creatingKind !== "skills" ? parseTags(newTools) : [],
        model: creatingKind !== "skills" ? newModel : "",
        argument_hint: creatingKind === "commands" ? newArgHint.trim() : undefined,
        origin: creatingKind === "skills" && newSynthesized ? "synthesized" : "user",
        category: newCategory.trim(),
        pinned: newPinned,
      });
      setCreatingKind(null);
      onToast({ text: `Saved ${kindSingular(creatingKind)} "${clean}" to your vault.` });
      await load();
      setOpenKey(`${creatingKind}:${clean}`);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  const runBulkUpdate = async (category: string | null, pinned: boolean | null, label: string) => {
    if (bulkSelectedTargets.length === 0) return;
    setBulkBusy(true);
    setErr("");
    try {
      const n = await ipc.vaultSkillsBulkUpdate(bulkSelectedTargets, category, pinned);
      setBulkSelected({});
      onToast({ text: `${label} (${n} ${n === 1 ? "item" : "items"}).` });
      await load();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBulkBusy(false);
    }
  };

  const runBulkDelete = async () => {
    if (bulkSelectedTargets.length === 0) return;
    const ok = await askConfirm({
      title: `Remove ${bulkSelectedTargets.length} selected items?`,
      message: "They move to your vault's _trash folder, so they remain recoverable.",
      confirmLabel: "Remove selected",
      danger: true,
    });
    if (!ok) return;
    setBulkBusy(true);
    setErr("");
    try {
      const moved = await ipc.vaultSkillsBulkDelete(bulkSelectedTargets);
      const n = moved.length;
      setBulkSelected({});
      onToast({
        text: `Removed ${n} ${n === 1 ? "item" : "items"} (kept in _trash).`,
        undo: async () => {
          await ipc.vaultSkillsRestore(moved);
          await load();
        },
      });
      await load();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBulkBusy(false);
    }
  };

  const renderCard = (item: ipc.LibraryItem) => {
    const k = `${item.kind}:${item.name}`;
    return (
      <SkillCard
        key={`${k}:${item.updated}:${item.pinned}:${item.synthesized}:${item.revision}:${item.category}:${item.body.length}`}
        item={item}
        existingNames={existingNames}
        savedMemories={savedMemories}
        open={openKey === k}
        bulkMode={bulkMode}
        selected={!!bulkSelected[k]}
        checkingUpdate={checkingKey === k}
        onSelectChange={(checked) => setBulkSelected((s) => ({ ...s, [k]: checked }))}
        onToggle={() => setOpenKey(openKey === k ? null : k)}
        onOpenMemory={onOpenMemory}
        onCheckUpdate={(it) => void checkUpdate(it)}
        onDone={(msg, focusKey) => {
          setOpenKey(focusKey ?? null);
          onToast({ text: msg });
          void load();
        }}
        onError={(e) => setErr(e)}
      />
    );
  };

  const renderSynthMonitor = () => (
    <div
      className="rounded-lg border p-2.5 mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
      style={{ ...border, background: "var(--bg-side)" }}
    >
      <div className="space-y-0.5">
        <div className="font-semibold flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1.5" style={{ color: "var(--accent)" }}><Icon name="merge" size={14} />Synthesized Skill Growth</span>
          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
            skills/synthesized/
          </span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5" style={dim}>
          <span>Skills grown: <strong style={{ color: "var(--fg)" }}>{synthStats.total}</strong></span>
          <span>Evolved (v2+): <strong style={{ color: "var(--fg)" }}>{synthStats.evolvedCount}</strong></span>
          <span>Total revisions: <strong style={{ color: "var(--fg)" }}>{synthStats.totalRevisions}</strong></span>
          <span>Grounded links: <strong style={{ color: "var(--fg)" }}>{synthStats.linkedMemories}</strong></span>
        </div>
      </div>
      <button
        type="button"
        className={secondary + " !py-1 !px-2.5 text-xs shrink-0"}
        style={border}
        disabled={synthBusy}
        onClick={() => void runSynthesize()}
      >
        {synthBusy ? "Analyzing memories…" : "Check memories for new skills / updates"}
      </button>
    </div>
  );

  const effectiveGrouped = viewMode === "grouped" && effectiveCategory === "all" && !effectiveQuery.trim() && !focusName;

  return (
    <div>
      <datalist id="skill-categories">
        {allCategoryChoices.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {!embedded && (
        <p className="text-xs mb-3" style={dim}>
          Pinned (<span className="inline-flex align-[-2px]" aria-hidden="true"><Icon name="pin" size={12} filled /></span>) and synthesized (<span className="inline-flex align-[-2px]" aria-hidden="true"><Icon name="merge" size={12} /></span>, in <span className="font-mono">skills/synthesized/</span>) skills are automatically available to connected AIs; all other skills stay on demand via <span className="font-mono">list_library</span> and <span className="font-mono">get_skill</span>.
        </p>
      )}

      {err && <div role="alert" className="mb-3 p-2.5 rounded text-sm error-box">{err}</div>}

      {!embedded && (
        <div className="flex flex-wrap items-center gap-2 mb-2.5">
          <div className="flex items-center gap-1 text-xs">
            {(["all", "skills", "agents", "commands"] as const).map((k) => (
              <button
                key={k}
                type="button"
                className="px-2.5 py-1 rounded border capitalize"
                style={{
                  ...border,
                  background: kindFilter === k ? "var(--bg-hover)" : undefined,
                  fontWeight: kindFilter === k ? 600 : 400,
                }}
                onClick={() => setKindFilter(k)}
              >
                {k === "all" ? `All (${items.length})` : `${kindLabel(k)}s (${items.filter((i) => i.kind === k).length})`}
              </button>
            ))}
          </div>
          <input
            className={field + " !w-auto flex-1 min-w-[10rem]"}
            style={border}
            aria-label="Search skills, agents and commands"
            placeholder="Search skills, agents, commands, categories, tags…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(60);
            }}
          />
          <select
            className="px-2 py-1 rounded border bg-transparent text-xs"
            style={border}
            aria-label="Sort skills"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SkillSort)}
          >
            <option value="pinned-az">Order: Pinned, Synthesized &amp; A–Z</option>
            <option value="revisions">Order: Most evolved (v#)</option>
            <option value="updated">Order: Recently updated</option>
            <option value="linked">Order: Most linked</option>
            <option value="name-za">Order: Name Z–A</option>
          </select>
          {selectedCategory === "all" && !query.trim() && (
            <button
              type="button"
              className={secondary + " !py-1 !px-2 text-xs"}
              style={border}
              onClick={() => setViewMode((m) => (m === "grouped" ? "flat" : "grouped"))}
            >
              {viewMode === "grouped" ? "Flat list" : "Group by category"}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        {embedded && (
          <span className="text-xs font-semibold uppercase tracking-wide mr-1" style={dim}>
            Vault Playbooks ({sortedFiltered.length})
          </span>
        )}
        <button
          type="button"
          className={primary + " text-xs !py-1"}
          style={{ background: "var(--accent)" }}
          disabled={synthBusy}
          onClick={() => void runSynthesize()}
        >
          {synthBusy ? "Synthesizing…" : "Synthesize from memories"}
        </button>
        {!embedded && (
          <button
            type="button"
            className={secondary + " text-xs !py-1"}
            style={border}
            onClick={() => {
              setImportOpen((v) => !v);
              setSynthOpen(false);
              setCreatingKind(null);
            }}
          >
            Import from repo or folder
          </button>
        )}
        <button type="button" className={secondary + " text-xs !py-1"} style={border} onClick={() => startCreate("skills")}>+ New skill</button>
        <button type="button" className={secondary + " text-xs !py-1"} style={border} onClick={() => startCreate("agents")}>+ New agent</button>
        <button type="button" className={secondary + " text-xs !py-1"} style={border} onClick={() => startCreate("commands")}>+ New command</button>
        {embedded && (
          <select
            className="px-2 py-1 rounded border bg-transparent text-xs ml-auto"
            style={border}
            aria-label="Sort skills"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SkillSort)}
          >
            <option value="pinned-az">Order: Pinned, Synthesized &amp; A–Z</option>
            <option value="revisions">Order: Most evolved (v#)</option>
            <option value="updated">Order: Recently updated</option>
            <option value="linked">Order: Most linked</option>
            <option value="name-za">Order: Name Z–A</option>
          </select>
        )}
        <button
          type="button"
          className={secondary + ` text-xs !py-1 ${embedded ? "" : "ml-auto"}`}
          style={{
            ...border,
            background: bulkMode ? "var(--accent-soft)" : undefined,
            color: bulkMode ? "var(--accent)" : undefined,
            fontWeight: bulkMode ? 600 : 400,
          }}
          onClick={() => {
            setBulkMode((b) => !b);
            setBulkSelected({});
          }}
        >
          {bulkMode ? "Done managing" : "Bulk manage"}
        </button>
      </div>

      {!embedded && kindFiltered.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3 pb-2.5 border-b text-xs" style={border} role="navigation" aria-label="Skill categories">
          <button
            type="button"
            className="px-2.5 py-1 rounded-full border"
            style={{
              ...border,
              background: selectedCategory === "all" ? "var(--accent-soft)" : undefined,
              color: selectedCategory === "all" ? "var(--accent)" : "var(--fg-dim)",
              fontWeight: selectedCategory === "all" ? 600 : 400,
            }}
            onClick={() => {
              setSelectedCategory("all");
              setVisibleCount(60);
            }}
          >
            All categories ({kindFiltered.length})
          </button>
          <button
            type="button"
            className="px-2.5 py-1 rounded-full border"
            style={{
              ...border,
              background: selectedCategory === "synthesized" ? "var(--accent-soft)" : undefined,
              color: selectedCategory === "synthesized" ? "var(--accent)" : "var(--fg-dim)",
              fontWeight: selectedCategory === "synthesized" ? 600 : 400,
            }}
            onClick={() => {
              setSelectedCategory("synthesized");
              setVisibleCount(60);
            }}
          >
            <span className="inline-flex items-center gap-1"><Icon name="merge" size={12} />Synthesized ({synthesizedCount})</span>
          </button>
          {pinnedCount > 0 && (
            <button
              type="button"
              className="px-2.5 py-1 rounded-full border"
              style={{
                ...border,
                background: selectedCategory === "pinned" ? "var(--accent-soft)" : undefined,
                color: selectedCategory === "pinned" ? "var(--accent)" : "var(--fg-dim)",
                fontWeight: selectedCategory === "pinned" ? 600 : 400,
              }}
              onClick={() => {
                setSelectedCategory("pinned");
                setVisibleCount(60);
              }}
            >
              <span className="inline-flex items-center gap-1"><Icon name="pin" size={12} filled />Pinned ({pinnedCount})</span>
            </button>
          )}
          {categoriesSummary.map((c) => {
            const active = selectedCategory === c.category;
            return (
              <button
                key={c.category}
                type="button"
                className="px-2.5 py-1 rounded-full border"
                style={{
                  ...border,
                  background: active ? "var(--accent-soft)" : undefined,
                  color: active ? "var(--accent)" : "var(--fg-dim)",
                  fontWeight: active ? 600 : 400,
                }}
                onClick={() => {
                  setSelectedCategory(c.category);
                  setVisibleCount(60);
                }}
              >
                {c.category} ({c.count})
              </button>
            );
          })}
        </div>
      )}

      {bulkMode && (
        <div className="ui-card p-2.5 mb-3 flex flex-wrap items-center gap-2 text-xs" style={{ background: "var(--bg-side)" }}>
          <span className="font-semibold">Selected: {bulkSelectedTargets.length}</span>
          <button
            type="button"
            className="px-2 py-1 rounded border"
            style={border}
            disabled={vaultInView.length === 0}
            onClick={() => {
              const next: Record<string, boolean> = {};
              for (const item of vaultInView) {
                next[`${item.kind}:${item.name}`] = true;
              }
              setBulkSelected(next);
            }}
          >
            Select all in view ({vaultInView.length})
          </button>
          {importSources.length > 0 && (
            <select
              className="px-2 py-1 rounded border bg-transparent text-xs max-w-[16rem]"
              style={border}
              aria-label="Select everything imported from a source"
              value={bulkSource}
              onChange={(e) => {
                const src = e.target.value;
                setBulkSource("");
                if (!src) return;
                setBulkSelected((cur) => {
                  const next = { ...cur };
                  for (const i of items) {
                    if (i.source === "vault" && i.source_repo === src) next[`${i.kind}:${i.name}`] = true;
                  }
                  return next;
                });
              }}
            >
              <option value="">Select all from source…</option>
              {importSources.map(([src, n]) => (
                <option key={src} value={src}>
                  {shortRepoLabel(src)} ({n})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="px-2 py-1 rounded border"
            style={border}
            disabled={bulkSelectedTargets.length === 0}
            onClick={() => setBulkSelected({})}
          >
            Clear
          </button>
          <span className="h-4 border-l mx-1" style={border} aria-hidden="true" />
          <input
            className="px-2 py-1 rounded border bg-transparent text-xs w-40"
            style={border}
            list="skill-categories"
            aria-label="Bulk target category"
            value={bulkCategory}
            onChange={(e) => setBulkCategory(e.target.value)}
          />
          <button
            type="button"
            className="px-2.5 py-1 rounded border"
            style={border}
            disabled={bulkBusy || bulkSelectedTargets.length === 0 || !bulkCategory.trim()}
            onClick={() => void runBulkUpdate(bulkCategory.trim(), null, `Moved to ${bulkCategory.trim()}`)}
          >
            Move category
          </button>
          <button
            type="button"
            className="px-2.5 py-1 rounded border"
            style={border}
            disabled={bulkBusy || bulkSelectedTargets.length === 0}
            onClick={() => void runBulkUpdate(null, true, "Pinned")}
          >
            <span className="inline-flex items-center gap-1"><Icon name="pin" size={12} />Pin</span>
          </button>
          <button
            type="button"
            className="px-2.5 py-1 rounded border"
            style={border}
            disabled={bulkBusy || bulkSelectedTargets.length === 0}
            onClick={() => void runBulkUpdate(null, false, "Unpinned")}
          >
            Unpin
          </button>
          <button
            type="button"
            className="px-2.5 py-1 rounded border ml-auto"
            style={{ ...border, color: "var(--danger)" }}
            disabled={bulkBusy || bulkSelectedTargets.length === 0}
            onClick={() => void runBulkDelete()}
          >
            Delete ({bulkSelectedTargets.length})
          </button>
        </div>
      )}

      {synthOpen && (
        <div className="ui-card p-3.5 mb-3 space-y-3" style={{ background: "var(--bg-side)" }}>
          <div className="flex items-center gap-2">
            <div className="font-semibold text-sm">AI Skill Synthesis</div>
            {synthResult && (
              <span className="text-xs" style={dim}>
                Analysed {synthResult.sent} memories ({synthResult.local ? "local model" : "cloud provider"}
                {synthResult.withheld > 0 ? `, ${synthResult.withheld} withheld for privacy` : ""})
              </span>
            )}
            <button type="button" className="ml-auto text-xs underline" style={dim} onClick={() => setSynthOpen(false)}>Close</button>
          </div>
          {synthBusy ? (
            <p className="text-xs" style={dim}>Clustering your decisions, lessons, and preferences into reusable SKILL.md playbooks…</p>
          ) : synthResult && synthResult.proposals.length === 0 ? (
            <p className="text-xs" style={dim}>No clear multi-memory skill clusters found yet. Keep adding decisions and lessons and check again later.</p>
          ) : (
            synthResult?.proposals.map((p) => (
              <ProposalCard
                key={`${p.name}:${p.action}`}
                proposal={p}
                savedMemories={savedMemories}
                onOpenMemory={onOpenMemory}
                onApprove={async (edited) => {
                  await ipc.vaultSkillSave({
                    kind: "skills",
                    name: edited.name,
                    description: edited.description,
                    body: edited.body,
                    tags: edited.tags,
                    origin: "synthesized",
                  });
                  await Promise.allSettled(
                    edited.sourceSlugs.map((slug) => ipc.memoryLinkArtifact(slug, `skill:${edited.name}`, false)),
                  );
                  setSynthResult((cur) =>
                    cur ? { ...cur, proposals: cur.proposals.filter((x) => x.name !== p.name) } : null,
                  );
                  onToast({
                    text: `${edited.action === "update" ? "Updated" : "Created"} skill "${edited.name}" and linked ${edited.sourceSlugs.length} source ${edited.sourceSlugs.length === 1 ? "memory" : "memories"}.`,
                  });
                  onMemoriesChanged();
                  await load();
                  setOpenKey(`skills:${edited.name}`);
                }}
                onDismiss={() =>
                  setSynthResult((cur) =>
                    cur ? { ...cur, proposals: cur.proposals.filter((x) => x.name !== p.name) } : null,
                  )
                }
              />
            ))
          )}
        </div>
      )}

      {importOpen && (
        <div className="ui-card p-3.5 mb-3 space-y-3" style={{ background: "var(--bg-side)" }}>
          <div className="flex items-center gap-2">
            <div className="font-semibold text-sm">Import Skills, Agents &amp; Commands from Git Repo or Folder</div>
            <button type="button" className="ml-auto text-xs underline" style={dim} onClick={() => setImportOpen(false)}>Close</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              className={field + " flex-1 min-w-[14rem]"}
              style={border}
              placeholder="https://github.com/org/skills-repo or local folder path…"
              value={importSource}
              onChange={(e) => setImportSource(e.target.value)}
            />
            <button
              type="button"
              className={secondary}
              style={border}
              onClick={async () => {
                const dir = await openDialog({ directory: true, title: "Choose a folder with skills, agents or commands" });
                if (typeof dir === "string" && dir) {
                  setImportSource(dir);
                  void runScanSource(dir);
                }
              }}
            >
              Browse folder…
            </button>
            <button
              type="button"
              className={primary}
              style={{ background: "var(--accent)" }}
              disabled={scanBusy}
              onClick={() => void runScanSource()}
            >
              {scanBusy ? "Scanning…" : "Scan"}
            </button>
          </div>

          {scanResult && (() => {
            const iq = importQuery.trim().toLowerCase();
            const n = importCounts(scanResult.items);
            const viewCands = scanResult.items.filter((c) => inView(c, importView));
            const matchingCands = iq
              ? viewCands.filter((c) =>
                  [c.name, c.description, c.tags.join(" "), c.rel_path].some((f) => f.toLowerCase().includes(iq)),
                )
              : viewCands;
            const visibleCands = showAllScanned ? matchingCands : matchingCands.slice(0, 80);
            const selectedCount = scanResult.items.filter((c) => selectedImport[`${c.kind}:${c.name}`]).length;
            const selectWhere = (pred: (c: ipc.ImportCandidate) => boolean) => {
              const next: Record<string, boolean> = {};
              for (const c of scanResult.items) {
                next[`${c.kind}:${c.name}`] = pred(c);
              }
              setSelectedImport(next);
            };
            return (
              <div className="space-y-2.5">
                {importFailures.length > 0 && (
                  <div className="rounded border p-2.5 text-xs error-box space-y-1">
                    <div className="font-semibold">
                      Skipped {importFailures.length} {importFailures.length === 1 ? "item" : "items"} during import:
                    </div>
                    <details open={importFailures.length <= 5}>
                      <summary className="cursor-pointer select-none underline">View failure details</summary>
                      <ul className="mt-1 space-y-0.5 pl-4 list-disc">
                        {importFailures.map((f, i) => (
                          <li key={`${f.name}-${i}`}>
                            <span className="font-mono font-semibold">{f.name}</span>: {f.reason}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                )}

                {scanResult.items.length === 0 ? (
                  <p className="text-xs" style={dim}>
                    No <code>SKILL.md</code> packages, agent files in an <code>agents/</code> folder, command files in a <code>commands/</code> folder, or skill collections found in that source.
                  </p>
                ) : (
                  <>
                    <div
                      className="sticky top-0 z-10 flex flex-wrap items-center gap-2 py-2 border-y"
                      style={{ ...border, background: "var(--bg-side)" }}
                    >
                      <button
                        type="button"
                        className={primary + " shrink-0"}
                        style={{ background: "var(--accent)" }}
                        disabled={importBusy || selectedCount === 0}
                        onClick={() => void importSelected()}
                      >
                        {importBusy ? `Importing ${selectedCount}…` : `Import selected (${selectedCount})`}
                      </button>
                      <button
                        type="button"
                        className="px-2 py-1 rounded border text-xs"
                        style={border}
                        title="Clean entries that are new, or updates to copies you have not edited"
                        onClick={() => selectWhere(selectedByDefault)}
                      >
                        Select new &amp; safe updates
                      </button>
                      <button
                        type="button"
                        className="px-2 py-1 rounded border text-xs"
                        style={border}
                        onClick={() => {
                          const shown = new Set(matchingCands.map((c) => `${c.kind}:${c.name}`));
                          selectWhere((c) => c.safety_flags.length === 0 && shown.has(`${c.kind}:${c.name}`));
                        }}
                      >
                        Select clean in view ({matchingCands.filter((c) => c.safety_flags.length === 0).length})
                      </button>
                      <button
                        type="button"
                        className="px-2 py-1 rounded border text-xs"
                        style={border}
                        onClick={() => setSelectedImport({})}
                      >
                        Clear
                      </button>
                      <input
                        className={field + " !w-auto flex-1 min-w-[10rem]"}
                        style={border}
                        aria-label="Filter scanned items"
                        placeholder="Filter scanned items…"
                        value={importQuery}
                        onChange={(e) => setImportQuery(e.target.value)}
                      />
                    </div>

                    <div className="text-xs" style={dim}>
                      Found {scanResult.items.length} {scanResult.items.length === 1 ? "entry" : "entries"}
                      {scanResult.commit ? ` at commit ${scanResult.commit}` : ""}: {n.new} new, {n.updates} changed, {n.known} already in your library
                      {n.duplicates > 0 ? `, ${n.duplicates} duplicates` : ""}
                      {iq ? ` · showing ${matchingCands.length} matching` : ""}. Only new entries and safe updates are ticked; flagged entries never are.
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-xs" role="group" aria-label="Show scanned entries">
                      {(
                        [
                          ["attention", "Needs attention"],
                          ["new", "New"],
                          ["updates", "Changed"],
                          ["known", "Already in library"],
                          ["duplicates", "Duplicates"],
                          ["all", "All"],
                        ] as [ImportView, string][]
                      ).map(([v, label]) => (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={importView === v}
                          className="px-2 py-1 rounded border"
                          style={importView === v ? { ...border, background: "var(--accent-soft)", color: "var(--accent)", fontWeight: 600 } : border}
                          onClick={() => {
                            setImportView(v);
                            setShowAllScanned(false);
                          }}
                        >
                          {label} ({n[v]})
                        </button>
                      ))}
                    </div>
                    {matchingCands.length === 0 && (
                      <p className="text-xs" style={dim}>
                        {importView === "attention" ? "Nothing new here: everything in this source is already in your library." : "No entries in this view."}
                      </p>
                    )}

                    <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                      {visibleCands.map((cand) => {
                        const k = `${cand.kind}:${cand.name}`;
                        const checked = !!selectedImport[k];
                        const hasFlags = cand.safety_flags.length > 0;
                        return (
                          <div key={k} className="rounded border p-2.5 text-xs space-y-1.5" style={{ ...border, background: "var(--bg)" }}>
                            <label className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                className="mt-0.5"
                                checked={checked}
                                onChange={(e) => setSelectedImport((s) => ({ ...s, [k]: e.target.checked }))}
                              />
                              <span className="flex-1 min-w-0">
                                <span className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-semibold text-sm">{cand.name}</span>
                                  <span className="px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                                    {kindLabel(cand.kind)}
                                  </span>
                                  {(() => {
                                    const b = statusBadge(cand, shortRepoLabel);
                                    return (
                                      <span className="px-1.5 py-0.5 rounded" style={TONE_STYLE[b.tone]} title={b.hint}>
                                        {b.label}
                                      </span>
                                    );
                                  })()}
                                  <span
                                    className="px-1.5 py-0.5 rounded"
                                    style={hasFlags ? { background: "var(--danger-bg, rgba(220,38,38,0.12))", color: "var(--danger)" } : { background: "var(--bg-hover)", color: "var(--fg-dim)" }}
                                  >
                                    {hasFlags ? `${cand.safety_flags.length} safety warning` : "Clean"}
                                  </span>
                                </span>
                                <span className="block mt-0.5" style={dim}>{cand.description}</span>
                                {hasFlags && (
                                  <span className="block mt-1 font-medium" style={{ color: "var(--danger)" }}>
                                    Warnings: {cand.safety_flags.join(" · ")}
                                  </span>
                                )}
                              </span>
                            </label>
                            <details>
                              <summary className="cursor-pointer select-none pl-5" style={dim}>Preview instructions ({cand.rel_path})</summary>
                              <pre className="mt-1.5 ml-5 p-2 rounded border whitespace-pre-wrap overflow-x-auto max-h-48" style={{ ...border, background: "var(--bg-side)" }}>
                                {cand.body}
                              </pre>
                            </details>
                          </div>
                        );
                      })}
                      {!showAllScanned && matchingCands.length > visibleCands.length && (
                        <button
                          type="button"
                          className="w-full py-2 rounded border text-xs hover:bg-[var(--bg-hover)]"
                          style={border}
                          onClick={() => setShowAllScanned(true)}
                        >
                          Show all {matchingCands.length} scanned items ({matchingCands.length - visibleCands.length} more)
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {creatingKind && (
        <div className="ui-card p-3 mb-3 space-y-2.5 text-sm">
          <div className="font-medium">New vault {creatingKind === "skills" ? "skill (SKILL.md)" : creatingKind === "commands" ? "slash command" : "agent persona"}</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="text-xs" style={dim}>Slug name
              <input
                className={field + " mt-0.5 font-mono"}
                style={border}
                autoFocus
                placeholder={creatingKind === "skills" ? "e.g. mobile-ui-craft" : creatingKind === "commands" ? "e.g. release-notes" : "e.g. architecture-reviewer"}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label className="text-xs" style={dim}>Category
              <input
                className={field + " mt-0.5"}
                style={border}
                list="skill-categories"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 text-xs pt-4 cursor-pointer" style={dim}>
              <input type="checkbox" checked={newPinned} onChange={(e) => setNewPinned(e.target.checked)} />
              <span>Pin to top</span>
            </label>
          </div>
          {creatingKind === "skills" && (
            <label className="flex items-center gap-2 text-xs cursor-pointer" style={dim}>
              <input type="checkbox" checked={newSynthesized} onChange={(e) => setNewSynthesized(e.target.checked)} />
              <span>
                Save in <span className="font-mono">skills/synthesized/</span> folder
              </span>
            </label>
          )}
          <label className="block text-xs" style={dim}>When to use (one-line description)
            <input
              className={field + " mt-0.5"}
              style={border}
              placeholder="e.g. Design and audit responsive mobile & PWA interfaces"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
            />
          </label>
          <label className="block text-xs" style={dim}>Instructions (markdown)
            <textarea
              className={field + " mt-0.5 font-mono text-xs"}
              style={border}
              rows={7}
              placeholder="# Checklist / Rules&#10;- Prioritize touch targets >= 44px..."
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs" style={dim}>Tags (comma separated)
              <input className={field + " mt-0.5"} style={border} placeholder="mobile, pwa, ui" value={newTags} onChange={(e) => setNewTags(e.target.value)} />
            </label>
            {creatingKind !== "skills" && (
              <label className="text-xs" style={dim}>{creatingKind === "commands" ? "Allowed tools" : "Preferred tools"} (comma separated)
                <input className={field + " mt-0.5"} style={border} placeholder="Read, Grep, Glob" value={newTools} onChange={(e) => setNewTools(e.target.value)} />
              </label>
            )}
          </div>
          {creatingKind !== "skills" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block text-xs" style={dim}>Suggested model (optional)
                <input className={field + " mt-0.5"} style={border} placeholder="inherit / pro / flash" value={newModel} onChange={(e) => setNewModel(e.target.value)} />
              </label>
              {creatingKind === "commands" && (
                <label className="block text-xs" style={dim}>Arguments hint (optional; the body can use $ARGUMENTS)
                  <input className={field + " mt-0.5 font-mono"} style={border} placeholder="[path]" value={newArgHint} onChange={(e) => setNewArgHint(e.target.value)} />
                </label>
              )}
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={saving} onClick={() => void submitCreate()}>
              {saving ? "Saving…" : "Save to vault"}
            </button>
            <button type="button" className="px-3 py-1 text-sm" onClick={() => setCreatingKind(null)}>Cancel</button>
          </div>
        </div>
      )}

      {!loading && effectiveCategory === "synthesized" && renderSynthMonitor()}

      {loading ? (
        <p className="text-sm" style={dim}>Loading skills bank…</p>
      ) : sortedFiltered.length === 0 ? (
        effectiveCategory === "synthesized" && synthStats.total === 0 && !effectiveQuery.trim() ? (
          <div className="ui-card p-4 text-sm space-y-2" style={{ background: "var(--bg-side)" }}>
            <div className="font-medium">No synthesized skills yet</div>
            <p className="text-xs" style={dim}>
              Skills synthesized from your captured MCP decisions, preferences, and lessons live in{" "}
              <span className="font-mono">skills/synthesized/</span> so you can track how your vault playbooks evolve over time.
            </p>
            <button
              type="button"
              className={primary + " text-xs"}
              style={{ background: "var(--accent)" }}
              disabled={synthBusy}
              onClick={() => void runSynthesize()}
            >
              {synthBusy ? "Synthesizing…" : "Synthesize from memories now"}
            </button>
          </div>
        ) : embedded ? null : (
          <p className="text-sm" style={dim}>
            {items.length === 0
              ? "No skills or agents in your vault yet. Synthesize from memories, import from a repo, or create one above — every connected AI can load it over MCP."
              : "No matching skills or agents."}
          </p>
        )
      ) : effectiveGrouped ? (
        <div className="space-y-3">
          {grouped.map((g) => {
            const isOpen = openGroups[g.category] ?? items.length <= 40;
            const shown = g.items.slice(0, 60);
            const focusTarget =
              g.category === "Pinned"
                ? "pinned"
                : g.category === "Synthesized"
                  ? "synthesized"
                  : g.category;
            return (
              <section key={g.category} className="rounded-lg border overflow-hidden" style={border}>
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-[var(--bg-hover)]"
                  style={{ background: "var(--bg-side)" }}
                  aria-expanded={isOpen}
                  onClick={() => setOpenGroups((s) => ({ ...s, [g.category]: !isOpen }))}
                >
                  <span className="inline-flex" style={dim}><Icon name={isOpen ? "chevronDown" : "chevronRight"} size={14} /></span>
                  <span className="font-semibold text-sm inline-flex items-center gap-1.5">
                    {g.category === "Pinned" ? (
                      <>
                        <Icon name="pin" size={13} filled />
                        Pinned
                      </>
                    ) : g.category === "Synthesized" ? (
                      <>
                        <Icon name="merge" size={13} />
                        Synthesized from Memory
                      </>
                    ) : (
                      g.category
                    )}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
                    {g.items.length}
                  </span>
                  {g.category !== "Pinned" && (
                    <span
                      role="button"
                      tabIndex={0}
                      className="ml-auto text-xs underline"
                      style={{ color: "var(--accent)" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCategory(focusTarget);
                        setVisibleCount(60);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          e.stopPropagation();
                          setSelectedCategory(focusTarget);
                          setVisibleCount(60);
                        }
                      }}
                    >
                      Focus category
                    </span>
                  )}
                </button>
                {isOpen && (
                  <div className="p-2.5">
                    {g.category === "Synthesized" && renderSynthMonitor()}
                    {shown.map(renderCard)}
                    {g.items.length > shown.length && (
                      <button
                        type="button"
                        className="w-full py-1.5 rounded border text-xs hover:bg-[var(--bg-hover)]"
                        style={border}
                        onClick={() => {
                          setSelectedCategory(focusTarget);
                          setVisibleCount(g.items.length);
                        }}
                      >
                        View all {g.items.length} in {g.category}
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <>
          {sortedFiltered.slice(0, visibleCount).map(renderCard)}
          {sortedFiltered.length > visibleCount && (
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                className={secondary + " flex-1"}
                style={border}
                onClick={() => setVisibleCount((c) => c + 60)}
              >
                Show 60 more ({sortedFiltered.length - visibleCount} remaining)
              </button>
              <button
                type="button"
                className={secondary}
                style={border}
                onClick={() => setVisibleCount(sortedFiltered.length)}
              >
                Show all ({sortedFiltered.length})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
