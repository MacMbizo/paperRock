import { useEffect, useState, type ReactNode } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { pickFolder } from "../lib/ipc";
import { projectScope } from "../lib/memory";
import { askText } from "../lib/dialogs";
import { MemoryForm } from "./MemoryForm";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;

/** Per-project memory: browse a project's notes, add to them, and generate its CLAUDE.md. */
export function ProjectsView({ saved, renderCard, onChanged }: {
  saved: ipc.Memory[];
  renderCard: (m: ipc.Memory) => ReactNode;
  onChanged: () => void;
}) {
  const [projects, setProjects] = useState<ipc.ProjectInfo[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [targets, setTargets] = useState<ipc.ExportTarget[]>([]);
  const [target, setTarget] = useState("claude");

  useEffect(() => {
    ipc.memoryTargets().then(setTargets).catch(() => setTargets([]));
  }, []);

  useEffect(() => {
    // refresh the project list whenever the memories behind it change
    ipc.memoryProjects().then(setProjects).catch((e) => setMsg(friendlyError(e)));
  }, [saved]);

  const newProject = async () => {
    const name = await askText({ title: "New project", message: "Notes for a project are loaded when you start Claude Code in a folder with this name.", placeholder: "Project (folder) name", confirmLabel: "Continue" });
    if (name?.trim()) {
      setCurrent(name.trim());
      setAdding(true);
    }
  };

  if (current === null) {
    return (
      <>
        <p className="text-xs mb-2" style={dim}>Project notes load automatically when you start Claude Code in a folder with the same name as the project.</p>
        {projects.length === 0 && <p className="text-sm mb-2" style={dim}>No project notes yet.</p>}
        {projects.map((p) => (
          <button key={p.name} className="w-full text-left px-3 py-2 rounded border mb-2 flex items-center" style={border} onClick={() => setCurrent(p.name)}>
            <span className="font-medium">{p.name}</span>
            <span className="ml-auto text-xs" style={dim}>{p.count} {p.count === 1 ? "note" : "notes"}</span>
          </button>
        ))}
        <button className="px-3 py-1 rounded border text-sm" style={border} onClick={newProject}>+ New project</button>
        {msg && <p className="text-xs mt-2" style={dim}>{msg}</p>}
      </>
    );
  }

  const notes = saved.filter((m) => m.scope.toLowerCase() === projectScope(current).toLowerCase());
  const back = () => { setCurrent(null); setAdding(false); setPreview(null); setMsg(""); };

  const showPreview = async () => {
    try {
      setPreview(await ipc.memoryProjectPreview(current));
      setMsg("");
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const write = async () => {
    const folder = await pickFolder();
    if (!folder) return;
    try {
      const path = await ipc.memoryProjectWrite(current, folder, target);
      setMsg(`Wrote the paperRock block to ${path}. Anything else in that file was left alone.`);
      setPreview(null);
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  return (
    <>
      <div className="flex items-center gap-2 mb-2">
        <button className="underline text-sm" onClick={back}>← Projects</button>
        <span className="font-semibold">{current}</span>
        <span className="ml-auto flex gap-2">
          <button className="px-2 py-1 rounded border text-xs" style={border} onClick={() => setAdding(true)}>+ Add note</button>
          <button className="px-2 py-1 rounded border text-xs" style={border} onClick={showPreview}>Export to a project…</button>
        </span>
      </div>
      {adding && <MemoryForm scope={projectScope(current)} type="project" onCreated={() => { setAdding(false); onChanged(); }} onCancel={() => setAdding(false)} />}
      {preview && (
        <div className="mb-3">
          <p className="text-xs mb-1" style={dim}>
            This block goes into a file in the project folder (often committed to git), so it only contains notes marked shareable. Personal and local-only notes are never included.
          </p>
          <label className="flex items-center gap-2 text-xs mb-2">
            Write it for
            <select className="bg-transparent border rounded px-1 flex-1 min-w-0" style={border} value={target} onChange={(e) => setTarget(e.target.value)}>
              {targets.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.path})</option>)}
            </select>
          </label>
          <pre className="text-xs overflow-x-auto whitespace-pre-wrap rounded p-2 mb-2" style={{ background: "var(--bg-side)", border: "1px solid var(--border)" }}>{preview}</pre>
          <div className="flex gap-2">
            <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={write}>Choose project folder and write…</button>
            <button className="px-3 py-1 text-sm" onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className="text-xs mb-2" style={dim}>{msg}</p>}
      {notes.length === 0 && !adding && <p className="text-sm" style={dim}>No notes for this project yet.</p>}
      {notes.map((m) => renderCard(m))}
    </>
  );
}
