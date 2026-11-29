import { useState } from "react";
import { friendlyError } from "../lib/errors";
import { save } from "@tauri-apps/plugin-dialog";
import * as ipc from "../lib/ipc";
import { markdownToDocx, noteToHtmlDocument, printHtml } from "../lib/export";
import { splitFrontmatter } from "../lib/frontmatter";
import { useDismiss } from "../lib/useDismiss";
import { useStore } from "../store";
import { Icon } from "./icons";

/** Export the open note as HTML, Word or Markdown, or print it (PDF via the print dialog). */
export function ExportMenu({ path }: { path: string }) {
  const saveNow = useStore((s) => s.saveNow);
  const pushToast = useStore((s) => s.pushToast);
  const [open, setOpen] = useState(false);
  const menuRef = useDismiss(open, () => setOpen(false));
  const title = path.split("/").pop()!.replace(/\.md$/, "");

  const run = async (kind: "html" | "docx" | "md" | "pdf") => {
    setOpen(false);
    try {
      await saveNow();
      const text = await ipc.readNote(path);
      if (kind === "pdf") return printHtml(noteToHtmlDocument(title, text));
      const target = await save({ defaultPath: `${title}.${kind}`, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
      if (!target) return;
      let bytes: Uint8Array;
      if (kind === "html") bytes = new TextEncoder().encode(noteToHtmlDocument(title, text));
      else if (kind === "md") bytes = new TextEncoder().encode(text);
      else bytes = await markdownToDocx(`# ${title}\n\n${splitFrontmatter(text).body}`);
      await ipc.exportWrite(target, bytes);
      pushToast("success", `Saved ${target}`);
    } catch (e) {
      pushToast("error", friendlyError(e));
    }
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--bg-hover)] text-xs"
        style={{ color: "var(--fg-dim)" }}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="download" size={13} />
        Export
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-1 rounded-lg border shadow-lg text-sm py-1"
          style={{ background: "var(--bg)", borderColor: "var(--border)", minWidth: 185 }}
        >
          {(
            [
              ["html", "HTML page"],
              ["docx", "Word document (.docx)"],
              ["md", "Markdown file"],
              ["pdf", "Print / save as PDF…"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="menuitem"
              className="block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)]"
              onClick={() => run(k)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
