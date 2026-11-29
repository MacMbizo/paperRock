import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { changed, lineDiff, type DiffLine } from "../lib/diff";
import { askConfirm, askText } from "../lib/dialogs";
import { useStore } from "../store";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" };

/** Git-backed version history for the open note: save versions, compare with the current text, restore. */
export function HistoryPanel({ path, onClose }: { path: string; onClose: () => void }) {
  const saveNow = useStore((s) => s.saveNow);
  const openNote = useStore((s) => s.openNote);
  const [status, setStatus] = useState<ipc.GitStatus | null>(null);
  const [commits, setCommits] = useState<ipc.Commit[]>([]);
  const [selected, setSelected] = useState<ipc.Commit | null>(null);
  const [diff, setDiff] = useState<DiffLine[] | null>(null);
  const [old, setOld] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const st = await ipc.gitStatus();
      setStatus(st);
      setCommits(st.is_repo ? await ipc.gitLog(path) : []);
    } catch (e) {
      setMsg(friendlyError(e));
    }
  }, [path]);

  useEffect(() => {
    let live = true;
    ipc
      .gitStatus()
      .then(async (st) => {
        if (!live) return;
        setStatus(st);
        const log = st.is_repo ? await ipc.gitLog(path) : [];
        if (live) setCommits(log);
      })
      .catch((e) => live && setMsg(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [path]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const view = (c: ipc.Commit) =>
    run(async () => {
      await saveNow();
      const [past, now] = await Promise.all([ipc.gitShow(path, c.hash), ipc.readNote(path)]);
      setSelected(c);
      setOld(past);
      // diff "then -> now" so additions are what you wrote since, deletions are what a restore would bring back
      setDiff(lineDiff(past, now));
    });

  const saveVersion = () =>
    run(async () => {
      const message = await askText({ title: "Save version", message: "Describe this version (optional).", allowEmpty: true, confirmLabel: "Save" });
      if (message === null) return;
      await saveNow();
      setMsg((await ipc.gitSnapshot(message)) ? "Version saved." : "Nothing has changed since the last version.");
      await load();
    });

  const restore = () =>
    run(async () => {
      if (!selected) return;
      const ok = await askConfirm({
        title: "Restore this version?",
        message: `This note will go back to the version from ${new Date(selected.date).toLocaleString()}. The current text is saved as a version first, so nothing is lost.`,
        confirmLabel: "Restore",
      });
      if (!ok) return;
      await saveNow();
      await ipc.gitSnapshot(`Before restoring ${path}`);
      await ipc.writeNote(path, old);
      await ipc.gitSnapshot(`Restored ${path} to ${selected.short}`);
      setSelected(null);
      setDiff(null);
      await openNote(path);
      await load();
      setMsg("Restored. The previous text is still in the history.");
    });

  return (
    <div className="mb-6 rounded border p-3 text-sm" style={{ ...border, background: "var(--bg-side)" }}>
      <div className="flex items-center gap-2 mb-2">
        <span className="font-medium">History</span>
        <span className="flex-1" />
        {status?.is_repo && (
          <button className="px-2 py-0.5 rounded border disabled:opacity-50" style={border} disabled={busy} onClick={saveVersion}>
            Save version
          </button>
        )}
        <button className="px-2 py-0.5" onClick={onClose}>Close</button>
      </div>

      {status && !status.available && <p style={dim}>Git was not found on this computer. Install Git to enable version history.</p>}
      {status?.available && !status.is_repo && (
        <div>
          <p className="mb-2" style={dim}>
            Version history uses Git inside the workspace folder. Your notes stay plain files; this only adds a hidden <code>.git</code> folder.
          </p>
          <button
            className="px-3 py-1 rounded text-on-accent disabled:opacity-50"
            style={{ background: "var(--accent)" }}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await ipc.gitInit();
                await ipc.gitSnapshot("Initial snapshot");
                await load();
              })
            }
          >
            Enable version history
          </button>
        </div>
      )}

      {status?.is_repo && commits.length === 0 && <p style={dim}>No saved versions of this note yet. Use “Save version”.</p>}
      {commits.map((c) => (
        <div
          key={c.hash}
          className="flex gap-2 px-1 py-0.5 rounded cursor-pointer hover:bg-[var(--bg-hover)]"
          style={selected?.hash === c.hash ? { background: "var(--bg-hover)" } : undefined}
          onClick={() => view(c)}
        >
          <span style={dim}>{new Date(c.date).toLocaleString()}</span>
          <span className="truncate">{c.message}</span>
        </div>
      ))}

      {diff && selected && (
        <div className="mt-3">
          <div className="flex items-center gap-2 mb-1">
            <span style={dim}>{changed(diff) ? "Compared with the current text (red = would come back, green = written since)" : "Identical to the current text"}</span>
            <span className="flex-1" />
            {changed(diff) && (
              <button className="px-2 py-0.5 rounded text-on-accent disabled:opacity-50" style={{ background: "var(--accent)" }} disabled={busy} onClick={restore}>
                Restore this version
              </button>
            )}
          </div>
          <pre className="max-h-72 overflow-auto rounded p-2 text-xs" style={{ background: "var(--bg)", ...border, border: "1px solid var(--border)" }}>
            {diff.map((l, i) => (
              <div key={i} style={{ background: l.type === "del" ? "rgba(229,72,77,0.18)" : l.type === "add" ? "rgba(48,164,108,0.18)" : undefined }}>
                {l.type === "del" ? "- " : l.type === "add" ? "+ " : "  "}
                {l.text}
              </div>
            ))}
          </pre>
        </div>
      )}
      {msg && <p className="mt-2 text-xs" style={dim}>{msg}</p>}
    </div>
  );
}
