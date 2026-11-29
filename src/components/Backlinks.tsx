import { useEffect, useState } from "react";
import * as ipc from "../lib/ipc";
import { backlinksOf, brokenIn, buildGraph, type Graph } from "../lib/links";
import { TYPE_LABELS, linkedMemoriesForNote, memoryTitle } from "../lib/memory";
import { useStore } from "../store";

const dim = { color: "var(--fg-dim)" } as const;

/** Notes that link here, broken links inside this note, and any agent memories linked to it. */
export function Backlinks({ path }: { path: string }) {
  const body = useStore((s) => s.body);
  const openNote = useStore((s) => s.openNote);
  const openLink = useStore((s) => s.openLink);
  const hasMemory = useStore((s) => !!s.memoryDigest);
  const memoryVersion = useStore((s) => s.memoryVersion);
  const openMemory = useStore((s) => s.openMemory);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [linkedMemories, setLinkedMemories] = useState<ipc.Memory[]>([]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () =>
        ipc
          .linkIndex()
          .then((idx) => live && setGraph(buildGraph(idx)))
          .catch(() => {}),
      800,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [path, body]);

  useEffect(() => {
    if (!hasMemory) return;
    let live = true;
    ipc
      .memoryList()
      .then((l) => live && setLinkedMemories(linkedMemoriesForNote(l.saved, path)))
      .catch(() => live && setLinkedMemories([]));
    return () => {
      live = false;
    };
  }, [path, hasMemory, memoryVersion]);

  if (!graph) return null;
  const back = backlinksOf(graph, path);
  const broken = brokenIn(graph, path);

  return (
    <div className="mt-8 pt-4 border-t text-sm" style={{ borderColor: "var(--border)" }}>
      <div className="font-medium mb-1">Backlinks ({back.length})</div>
      {back.length === 0 && <div style={dim}>No other note links here. Use [[{path.split("/").pop()?.replace(/\.md$/, "")}]] to link to this note.</div>}
      {back.map((p) => (
        <div key={p}>
          <button className="underline" style={{ color: "var(--accent)" }} onClick={() => openNote(p)}>
            {p.replace(/\.md$/, "")}
          </button>
        </div>
      ))}
      {broken.length > 0 && (
        <div className="mt-4">
          <div className="font-medium mb-1 text-[var(--danger)]">Broken links ({broken.length})</div>
          {broken.map((t) => (
            <div key={t}>
              <span className="mr-2">[[{t}]]</span>
              <button className="underline" style={dim} onClick={() => openLink(t)}>
                create note
              </button>
            </div>
          ))}
        </div>
      )}
      {hasMemory && linkedMemories.length > 0 && (
        <div className="mt-4">
          <div className="font-medium mb-1">Linked agent memories ({linkedMemories.length})</div>
          <div className="flex flex-wrap gap-1.5">
            {linkedMemories.map((m) => (
              <button
                key={m.slug}
                type="button"
                className="px-2 py-1 rounded border text-xs hover:bg-[var(--bg-hover)] text-left"
                style={{ borderColor: "var(--border)" }}
                title={m.cue ? `Cue: ${m.cue}` : m.description}
                onClick={() => void openMemory("all", m.slug)}
              >
                <span className="font-medium">{memoryTitle(m)}</span>
                <span className="ml-1.5" style={dim}>{TYPE_LABELS[m.mtype] ?? m.mtype}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
