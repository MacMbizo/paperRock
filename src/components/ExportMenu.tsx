import { useState } from "react";
import { friendlyError } from "../lib/errors";
import { save } from "@tauri-apps/plugin-dialog";
import * as ipc from "../lib/ipc";
import { markdownToDocx, noteToHtmlDocument } from "../lib/export";
import { splitFrontmatter } from "../lib/frontmatter";
import { useStore } from "../store";

const dim = { color: "var(--fg-dim)" } as const;

/** Print the standalone HTML through a hidden frame so the system print dialog can "Save as PDF". */
function printHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

/** Export the open note as HTML, Word or Markdown, or print it (PDF via the print dialog). */
export function ExportMenu({ path }: { path: string }) {
  const saveNow = useStore((s) => s.saveNow);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const title = path.split("/").pop()!.replace(/\.md$/, "");

  const run = async (kind: "html" | "docx" | "md" | "pdf") => {
    setOpen(false);
    setMsg(null);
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
      setMsg(`Saved ${target}`);
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  return (
    <span className="relative ml-3">
      <button className="underline" onClick={() => setOpen(!open)}>Export</button>
      {open && (
        <div className="absolute z-40 mt-1 rounded border shadow-lg text-sm" style={{ background: "var(--bg)", borderColor: "var(--border)", minWidth: 170 }}>
          {(
            [
              ["html", "HTML page"],
              ["docx", "Word document (.docx)"],
              ["md", "Markdown file"],
              ["pdf", "Print / save as PDF…"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} className="block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)]" onClick={() => run(k)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {msg && <span className="ml-2" style={dim}>{msg}</span>}
    </span>
  );
}
