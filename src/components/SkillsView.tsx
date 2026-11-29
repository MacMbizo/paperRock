import { useCallback, useEffect, useState } from "react";
import { askConfirm } from "../lib/dialogs";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { formatOrigin, parseTags } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const primary = "px-3 py-1 rounded text-on-accent text-sm";
const secondary = "px-3 py-1 rounded border text-sm";

type Toast = { text: string; undo?: () => Promise<void> };
type KindFilter = "all" | "skills" | "agents";

function slugHint(name: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(name.trim());
}

function SkillCard({ item, open, onToggle, onDone, onError }: {
  item: ipc.LibraryItem;
  open: boolean;
  onToggle: () => void;
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [description, setDescription] = useState(item.description);
  const [body, setBody] = useState(item.body);
  const [tagText, setTagText] = useState(item.tags.join(", "));
  const [toolsText, setToolsText] = useState(item.tools.join(", "));
  const [model, setModel] = useState(item.model);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const isVault = item.source === "vault";
  const mcpCall = item.kind === "skills" ? `get_skill("${item.name}")` : `get_agent("${item.name}")`;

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

  const save = async () => {
    setBusy(true);
    try {
      await ipc.vaultSkillSave({
        kind: item.kind,
        name: item.name,
        description,
        body,
        tags: parseTags(tagText),
        tools: item.kind === "agents" ? parseTags(toolsText) : [],
        model: item.kind === "agents" ? model : "",
        origin: item.origin || "user",
      });
      onDone(`Saved ${item.kind === "skills" ? "skill" : "agent"} "${item.name}".`);
    } catch (e) {
      onError(friendlyError(e));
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
      });
      onDone(`Copied "${item.name}" into your Vault Skills Bank.`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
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
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-card mb-2.5">
      <div className="flex items-start gap-2 px-3 py-2.5">
        <button type="button" className="flex-1 min-w-0 text-left" aria-expanded={open} onClick={onToggle}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium font-mono text-sm">{item.name}</span>
            <span
              className="text-[11px] px-1.5 py-0.5 rounded"
              style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
            >
              {item.kind === "skills" ? "Skill" : "Agent"}
            </span>
            <span
              className="text-[11px] px-1.5 py-0.5 rounded"
              style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}
            >
              {isVault ? "Vault" : "Workspace"}
            </span>
            {item.tags.map((t) => (
              <span key={t} className="text-[11px] px-1.5 py-0.5 rounded border" style={{ ...border, color: "var(--fg-dim)" }}>
                #{t}
              </span>
            ))}
          </div>
          <div className="text-xs mt-1" style={dim}>
            {item.description}
          </div>
        </button>
        <button
          type="button"
          className="text-[11px] font-mono px-2 py-1 rounded border shrink-0 hover:bg-[var(--bg-hover)]"
          style={{ ...border, color: "var(--fg-dim)" }}
          title="Copy MCP call"
          onClick={copyMcp}
        >
          {copied ? "Copied!" : mcpCall}
        </button>
      </div>

      {open && (
        <div className="px-3 pb-3 pt-2 border-t text-sm space-y-2.5" style={border}>
          {isVault ? (
            <>
              <label className="block text-xs" style={dim}>When to use (description)
                <input className={field + " mt-0.5"} style={border} value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
              <label className="block text-xs" style={dim}>Instructions (markdown)
                <textarea className={field + " mt-0.5 font-mono text-xs"} style={border} rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="text-xs" style={dim}>Tags (comma separated)
                  <input className={field + " mt-0.5"} style={border} value={tagText} onChange={(e) => setTagText(e.target.value)} />
                </label>
                {item.kind === "agents" && (
                  <label className="text-xs" style={dim}>Preferred tools (comma separated)
                    <input className={field + " mt-0.5"} style={border} placeholder="Read, Grep, Glob" value={toolsText} onChange={(e) => setToolsText(e.target.value)} />
                  </label>
                )}
              </div>
              {item.kind === "agents" && (
                <label className="block text-xs" style={dim}>Suggested model (optional)
                  <input className={field + " mt-0.5"} style={border} placeholder="inherit / pro / flash" value={model} onChange={(e) => setModel(e.target.value)} />
                </label>
              )}
              <div className="text-xs" style={dim}>
                <span className="font-mono">{item.path}</span>
                {item.origin ? ` · via ${formatOrigin(item.origin)}` : ""}
                {item.updated ? ` · updated ${item.updated}` : ""}
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={save}>
                  Save
                </button>
                <button type="button" className="px-3 py-1 text-sm ml-auto" style={{ color: "var(--danger)" }} disabled={busy} onClick={remove}>
                  Remove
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
                <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={busy} onClick={promoteToVault}>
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

/** Central Vault Skills & Agents Bank served over MCP across every AI/IDE. */
export function SkillsView({ onToast }: { onToast: (t?: Toast) => void }) {
  const [items, setItems] = useState<ipc.LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [creatingKind, setCreatingKind] = useState<"skills" | "agents" | null>(null);

  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newTags, setNewTags] = useState("");
  const [newTools, setNewTools] = useState("");
  const [newModel, setNewModel] = useState("");
  const [saving, setSaving] = useState(false);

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
  }, []);

  const startCreate = (kind: "skills" | "agents") => {
    setCreatingKind(kind);
    setNewName("");
    setNewDesc("");
    setNewBody("");
    setNewTags("");
    setNewTools("");
    setNewModel("");
    setErr("");
  };

  const submitCreate = async () => {
    if (!creatingKind) return;
    const clean = newName.trim().toLowerCase().replace(/\s+/g, "-");
    if (!slugHint(clean)) {
      setErr("Name must be lowercase letters, digits, or dashes (e.g. mobile-ui-craft).");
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
        tools: creatingKind === "agents" ? parseTags(newTools) : [],
        model: creatingKind === "agents" ? newModel : "",
        origin: "user",
      });
      setCreatingKind(null);
      onToast({ text: `Saved ${creatingKind === "skills" ? "skill" : "agent"} "${clean}" to your vault.` });
      await load();
      setOpenKey(`${creatingKind}:${clean}`);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  const q = query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (kindFilter !== "all" && item.kind !== kindFilter) return false;
    if (!q) return true;
    return [item.name, item.description, item.tags.join(" "), item.body].some((f) => f.toLowerCase().includes(q));
  });

  return (
    <div>
      <p className="text-xs mb-3" style={dim}>
        Reusable skills and agent personas stored directly in your central vault and served to any MCP client via <code>list_library</code>, <code>get_skill</code>, and <code>get_agent</code>.
      </p>

      {err && <div role="alert" className="mb-3 p-2.5 rounded text-sm error-box">{err}</div>}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex items-center gap-1 text-xs">
          {(["all", "skills", "agents"] as const).map((k) => (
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
              {k === "all" ? `All (${items.length})` : k === "skills" ? `Skills (${items.filter((i) => i.kind === "skills").length})` : `Agents (${items.filter((i) => i.kind === "agents").length})`}
            </button>
          ))}
        </div>
        <input
          className={field + " !w-auto flex-1 min-w-[12rem]"}
          style={border}
          aria-label="Search skills and agents"
          placeholder="Filter skills & agents…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className={secondary} style={border} onClick={() => startCreate("skills")}>+ New skill</button>
        <button type="button" className={secondary} style={border} onClick={() => startCreate("agents")}>+ New agent</button>
      </div>

      {creatingKind && (
        <div className="ui-card p-3 mb-3 space-y-2.5 text-sm">
          <div className="font-medium">New vault {creatingKind === "skills" ? "skill (SKILL.md)" : "agent persona"}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs" style={dim}>Slug name
              <input
                className={field + " mt-0.5 font-mono"}
                style={border}
                autoFocus
                placeholder={creatingKind === "skills" ? "e.g. mobile-ui-craft" : "e.g. architecture-reviewer"}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label className="text-xs" style={dim}>When to use (one-line description)
              <input
                className={field + " mt-0.5"}
                style={border}
                placeholder="e.g. Design and audit responsive mobile & PWA interfaces"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </label>
          </div>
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
            {creatingKind === "agents" && (
              <label className="text-xs" style={dim}>Preferred tools (comma separated)
                <input className={field + " mt-0.5"} style={border} placeholder="Read, Grep, Glob" value={newTools} onChange={(e) => setNewTools(e.target.value)} />
              </label>
            )}
          </div>
          {creatingKind === "agents" && (
            <label className="block text-xs" style={dim}>Suggested model (optional)
              <input className={field + " mt-0.5"} style={border} placeholder="inherit / pro / flash" value={newModel} onChange={(e) => setNewModel(e.target.value)} />
            </label>
          )}
          <div className="flex gap-2 pt-1">
            <button type="button" className={primary} style={{ background: "var(--accent)" }} disabled={saving} onClick={submitCreate}>
              {saving ? "Saving…" : "Save to vault"}
            </button>
            <button type="button" className="px-3 py-1 text-sm" onClick={() => setCreatingKind(null)}>Cancel</button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-sm" style={dim}>Loading skills bank…</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm" style={dim}>
          {items.length === 0
            ? "No skills or agents in your vault yet. Create one above or draft one from Growth & nudges — every connected AI can load it over MCP."
            : "No matching skills or agents."}
        </p>
      ) : (
        filtered.map((item) => {
          const k = `${item.kind}:${item.name}`;
          return (
            <SkillCard
              key={k + item.updated + item.body.length}
              item={item}
              open={openKey === k}
              onToggle={() => setOpenKey(openKey === k ? null : k)}
              onDone={(msg) => {
                setOpenKey(null);
                onToast({ text: msg });
                void load();
              }}
              onError={(e) => setErr(e)}
            />
          );
        })
      )}
    </div>
  );
}
