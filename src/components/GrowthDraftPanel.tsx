import { useEffect, useMemo, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { friendlyError } from "../lib/errors";
import { joinFrontmatter } from "../lib/frontmatter";
import { draftMemoryFromGrowth, draftWorkspaceArtifact, growthKind, type DraftKind, type PromoteMode } from "../lib/growth";
import { uniquePath } from "../lib/import";
import * as ipc from "../lib/ipc";
import { TEMPLATES, parseSchema, stringifySchema } from "../lib/schema";
import { useStore } from "../store";
import { MemoryForm } from "./MemoryForm";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";

function collectWorkspace(nodes: ipc.TreeNode[]): { schemas: string[]; files: string[] } {
  const schemas: string[] = [];
  const files: string[] = [];
  const walk = (list: ipc.TreeNode[]) => {
    for (const n of list) {
      if (n.is_dir) {
        if (n.has_schema) schemas.push(n.path);
        walk(n.children);
      } else {
        files.push(n.path);
      }
    }
  };
  walk(nodes);
  return { schemas, files };
}

/** Inline drawer for turning a growth entry into either a shareable memory rule/standard or a workspace Skill/Agent file. */
export function GrowthDraftPanel({ entry, mode, onSaved, onOpenWorkspaceNote, onClose }: {
  entry: ipc.Memory;
  mode: "promote" | "artifact";
  onSaved: (message: string) => void;
  onOpenWorkspaceNote: (relPath: string) => void;
  onClose: () => void;
}) {
  const kindOfEntry = growthKind(entry);
  const isStrength = kindOfEntry === "strength";

  const [promoteMode, setPromoteMode] = useState<PromoteMode>(() => (isStrength ? "standard" : "guardrail"));
  const [draftKind, setDraftKind] = useState<DraftKind>(() => (isStrength ? "agents" : "skills"));
  const [slug, setSlug] = useState(() => draftWorkspaceArtifact(entry, isStrength ? "agents" : "skills").name);
  const [description, setDescription] = useState(() => draftWorkspaceArtifact(entry, isStrength ? "agents" : "skills").description);
  const [body, setBody] = useState(() => draftWorkspaceArtifact(entry, isStrength ? "agents" : "skills").body);
  const [collectionDir, setCollectionDir] = useState<string | null>(null);
  const [createdVaultItem, setCreatedVaultItem] = useState<ipc.LibraryItem | null>(null);
  const [createdPath, setCreatedPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const workspace = useStore((s) => s.workspace);
  const tree = useStore((s) => s.tree);
  const workspaceFiles = useMemo(() => (workspace ? collectWorkspace(tree) : { schemas: [], files: [] }), [workspace, tree]);

  useEffect(() => {
    if (mode !== "artifact" || !workspace) return;
    let live = true;
    Promise.all(
      workspaceFiles.schemas.map(async (dir) => {
        try {
          const text = await ipc.readNote(`${dir}/_schema.yaml`);
          const sch = parseSchema(text);
          return sch?.exportKind === draftKind ? dir : null;
        } catch {
          return null;
        }
      }),
    ).then((hits) => {
      if (live) setCollectionDir(hits.find((d): d is string => d !== null) ?? null);
    });
    return () => {
      live = false;
    };
  }, [mode, workspace, workspaceFiles.schemas, draftKind]);

  if (mode === "promote") {
    const draft = draftMemoryFromGrowth(entry, promoteMode);
    const heading =
      promoteMode === "standard"
        ? "Turn strength into a shareable Standard"
        : promoteMode === "guardrail"
          ? "Create Guardrail rule"
          : "Create Coach nudge";

    return (
      <div className="mt-2 pt-2 border-t" style={border}>
        {!isStrength && (
          <div className="flex flex-wrap items-center gap-2 mb-2 text-xs">
            <span style={dim}>How should agents handle this?</span>
            <div className="flex gap-1" role="radiogroup" aria-label="Rule style">
              <button
                type="button"
                role="radio"
                aria-checked={promoteMode === "guardrail"}
                className="px-2 py-1 rounded border"
                style={{ ...border, background: promoteMode === "guardrail" ? "var(--bg-hover)" : undefined, fontWeight: promoteMode === "guardrail" ? 600 : 400 }}
                onClick={() => setPromoteMode("guardrail")}
              >
                Guardrail (catch it for me)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={promoteMode === "coach"}
                className="px-2 py-1 rounded border"
                style={{ ...border, background: promoteMode === "coach" ? "var(--bg-hover)" : undefined, fontWeight: promoteMode === "coach" ? 600 : 400 }}
                onClick={() => setPromoteMode("coach")}
              >
                Coach (nudge me)
              </button>
            </div>
          </div>
        )}
        <MemoryForm
          key={`${entry.slug}-${promoteMode}`}
          initial={draft}
          heading={heading}
          hint="Your private growth note stays local-only. Only this neutral operational rule is saved as shareable with agents."
          onCreated={async (createdSlug) => {
            try {
              await ipc.memoryLinkArtifact(entry.slug, `memory:${createdSlug}`, promoteMode === "guardrail");
              onSaved(`Created "${draft.name}" and linked it.`);
            } catch (e) {
              onSaved(`Created "${draft.name}", though linking failed: ${friendlyError(e)}`);
            }
          }}
          onCancel={onClose}
        />
      </div>
    );
  }

  const switchArtifactKind = (next: DraftKind) => {
    setDraftKind(next);
    const nextDraft = draftWorkspaceArtifact(entry, next);
    setSlug(nextDraft.name);
    setDescription(nextDraft.description);
    setBody(nextDraft.body);
    setCreatedVaultItem(null);
    setCreatedPath(null);
    setErr("");
  };

  const cleanSlug = slug.trim();
  const slugProblem = !cleanSlug
    ? "Give the file a slug."
    : !/^[a-z0-9-]+$/.test(cleanSlug)
      ? "Slug may contain only lowercase letters, digits and hyphens."
      : cleanSlug.length > 64
        ? "Slug must be at most 64 characters."
        : "";

  const frontmatter: Record<string, unknown> =
    draftKind === "skills"
      ? { name: cleanSlug, description: description.trim(), tags: ["from-growth"] }
      : { name: cleanSlug, description: description.trim(), tools: ["Read", "Grep", "Glob"], model: "inherit" };
  const markdown = joinFrontmatter(frontmatter, body);

  const defaultDir = draftKind === "skills" ? "Skills" : "Agents";
  const resolvedDir = workspace ? collectionDir : null;
  const targetDir = resolvedDir ?? defaultDir;
  const targetPath = uniquePath(targetDir, cleanSlug || "draft", workspaceFiles.files);

  const createInVault = async () => {
    if (slugProblem) return setErr(slugProblem);
    if (!description.trim()) return setErr("Add a short description.");
    if (!body.trim()) return setErr("Add the markdown body.");
    setBusy(true);
    setErr("");
    try {
      const saved = await ipc.vaultSkillSave({
        kind: draftKind,
        name: cleanSlug,
        description: description.trim(),
        body: body.trim(),
        tools: draftKind === "agents" ? ["Read", "Grep", "Glob"] : [],
        model: draftKind === "agents" ? "inherit" : "",
        tags: ["from-growth"],
        origin: "user",
      });
      const prefix = draftKind === "skills" ? "skill" : "agent";
      await ipc.memoryLinkArtifact(entry.slug, `${prefix}:${saved.name}`, draftKind === "skills" && !isStrength);
      setCreatedVaultItem(saved);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const createInWorkspace = async () => {
    if (slugProblem) return setErr(slugProblem);
    if (!description.trim()) return setErr("Add a short description.");
    if (!body.trim()) return setErr("Add the markdown body.");
    setBusy(true);
    setErr("");
    try {
      if (!resolvedDir) {
        const tpl = TEMPLATES.find((t) => t.key === draftKind);
        if (!tpl) throw new Error("Missing collection template");
        await ipc.createFolder(targetDir);
        await ipc.writeNote(`${targetDir}/_schema.yaml`, stringifySchema({ ...tpl.schema, name: targetDir }));
      }
      await ipc.createNote(targetPath);
      await ipc.writeNote(targetPath, markdown);
      await useStore.getState().refresh();
      await ipc.memoryLinkArtifact(entry.slug, `note:${targetPath}`, draftKind === "skills" && !isStrength);
      setCreatedPath(targetPath);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const saveStandalone = async () => {
    if (slugProblem) return setErr(slugProblem);
    if (!description.trim()) return setErr("Add a short description.");
    if (!body.trim()) return setErr("Add the markdown body.");
    setErr("");
    try {
      const dest = await save({ defaultPath: `${cleanSlug}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] });
      if (!dest) return;
      await ipc.exportWrite(dest, new TextEncoder().encode(markdown));
      onSaved(`Saved ${dest}.`);
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  return (
    <div className="mt-2 rounded border p-3 text-sm" style={{ ...border, background: "var(--bg-side)" }}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="font-medium">Draft reusable {draftKind === "skills" ? "skill" : "agent"}</span>
        <div className="flex gap-1 ml-auto text-xs" role="radiogroup" aria-label="Artifact kind">
          <button
            type="button"
            role="radio"
            aria-checked={draftKind === "skills"}
            className="px-2 py-1 rounded border"
            style={{ ...border, background: draftKind === "skills" ? "var(--bg-hover)" : undefined, fontWeight: draftKind === "skills" ? 600 : 400 }}
            onClick={() => switchArtifactKind("skills")}
          >
            Skill (SKILL.md)
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={draftKind === "agents"}
            className="px-2 py-1 rounded border"
            style={{ ...border, background: draftKind === "agents" ? "var(--bg-hover)" : undefined, fontWeight: draftKind === "agents" ? 600 : 400 }}
            onClick={() => switchArtifactKind("agents")}
          >
            Agent persona
          </button>
        </div>
      </div>
      <p className="text-xs mb-2" style={dim}>
        Bridges this entry into a reusable {draftKind === "skills" ? "skill" : "agent"} file without personal reflection prose.
      </p>
      {err && <div className="mb-2 p-2 rounded text-xs error-box">{err}</div>}
      {createdVaultItem ? (
        <div className="rounded border p-2.5 text-xs mb-1" style={{ ...border, background: "var(--bg)" }}>
          <div className="font-medium mb-1">
            Saved <span className="font-mono">{createdVaultItem.path}</span> to your Vault Skills Bank and linked it to this entry.
          </div>
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              className="px-3 py-1 rounded text-on-accent text-xs"
              style={{ background: "var(--accent)" }}
              onClick={() => void useStore.getState().openMemory("skills")}
            >
              Open Skills bank
            </button>
            <button
              type="button"
              className="px-2 py-1 rounded border text-xs"
              style={border}
              onClick={() => onSaved(`Saved ${createdVaultItem.name} to Vault Skills Bank.`)}
            >
              Done
            </button>
          </div>
        </div>
      ) : createdPath ? (
        <div className="rounded border p-2.5 text-xs mb-1" style={{ ...border, background: "var(--bg)" }}>
          <div className="font-medium mb-1">Created <span className="font-mono">{createdPath}</span> and linked it to this entry.</div>
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              className="px-3 py-1 rounded text-on-accent text-xs"
              style={{ background: "var(--accent)" }}
              onClick={() => onOpenWorkspaceNote(createdPath)}
            >
              Open in editor
            </button>
            <button
              type="button"
              className="px-2 py-1 rounded border text-xs"
              style={border}
              onClick={() => onSaved(`Created ${createdPath}.`)}
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs" style={dim}>Name (slug)
              <input className={field} style={border} value={slug} onChange={(e) => setSlug(e.target.value)} />
            </label>
            <label className="text-xs" style={dim}>Description
              <input className={field} style={border} value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
          </div>
          <label className="block text-xs mt-2" style={dim}>Markdown body
            <textarea className={field} style={border} rows={7} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>
          <p className="text-xs mt-2" style={dim}>
            Saves to <span className="font-mono">{draftKind === "skills" ? `skills/${cleanSlug || "draft"}/SKILL.md` : `agents/${cleanSlug || "draft"}.md`}</span> in your vault so every MCP client can load it.
            {workspace && (
              <>
                {" "}Or save into workspace:{" "}
                <span className="font-mono">{resolvedDir ? targetPath : `${targetDir}/...`}</span>
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              type="button"
              className="px-3 py-1 rounded text-on-accent text-sm disabled:opacity-50"
              style={{ background: "var(--accent)" }}
              disabled={busy}
              onClick={createInVault}
            >
              {busy ? "Saving…" : "Save to Vault Skills Bank"}
            </button>
            {workspace ? (
              <button
                type="button"
                className="px-3 py-1 rounded border text-sm disabled:opacity-50"
                style={border}
                disabled={busy}
                onClick={createInWorkspace}
              >
                Save in workspace
              </button>
            ) : (
              <button
                type="button"
                className="px-3 py-1 rounded border text-sm"
                style={border}
                onClick={saveStandalone}
              >
                Export .md file…
              </button>
            )}
            <button type="button" className="px-3 py-1 text-sm ml-auto" onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
