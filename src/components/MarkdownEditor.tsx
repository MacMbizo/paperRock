import { useEffect, useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import Placeholder from "@tiptap/extension-placeholder";
import { baseExtensions } from "../lib/editor-extensions";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { SlashCommand } from "../lib/slash";
import { WikiSuggest } from "../lib/wikisuggest";
import type { TreeNode } from "../lib/ipc";
import { useStore } from "../store";
import { EditorToolbar } from "./EditorToolbar";

const notePaths = (nodes: TreeNode[]): string[] => nodes.flatMap((n) => (n.is_dir ? notePaths(n.children) : [n.path]));

const IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

function firstImageFile(files: FileList | null | undefined): File | null {
  if (!files) return null;
  for (const f of Array.from(files)) {
    if (IMAGE_MIME.has(f.type) || IMAGE_EXT.test(f.name)) return f;
  }
  return null;
}

interface Props {
  /** Current markdown to show; read when the editor is created and whenever `resetKey` changes (not on every keystroke). */
  getInitial: () => string;
  /** Change this to load different content into the editor. */
  resetKey: unknown;
  onChange: (markdown: string) => void;
  onOpenLink: (target: string) => void;
}

/** The WYSIWYG markdown editor, independent of where its text is stored (used by the main pane and the split pane). */
export function MarkdownEditor({ getInitial, resetKey, onChange, onOpenLink }: Props) {
  const pushToast = useStore((s) => s.pushToast);
  // latest callbacks, readable from editor events without re-creating the editor
  const change = useRef(onChange);
  const initial = useRef(getInitial);
  useEffect(() => {
    change.current = onChange;
    initial.current = getInitial;
  });

  const editor = useEditor({
    extensions: [
      ...baseExtensions(),
      Placeholder.configure({ placeholder: "Start writing, or type / for commands…" }),
      WikiSuggest.configure({ getPaths: () => notePaths(useStore.getState().tree) }),
      SlashCommand,
    ],
    content: getInitial(),
    onUpdate: ({ editor }) => {
      // tiptap-markdown adds a `markdown` storage with getMarkdown()
      change.current((editor.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown());
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.commands.setContent(initial.current(), { emitUpdate: false });
  }, [resetKey, editor]);

  const insertImageFile = async (file: File) => {
    if (!editor || editor.isDestroyed) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const name = file.name && IMAGE_EXT.test(file.name) ? file.name : "image.png";
      const rel = await ipc.saveAsset(name, bytes);
      const alt = name.replace(/\.[^.]+$/, "");
      editor.chain().focus().insertContent({ type: "image", attrs: { src: rel, alt } }).run();
    } catch (e) {
      pushToast("error", friendlyError(e));
    }
  };

  return (
    <div
      className="editor"
      onClick={(e) => {
        const el = (e.target as HTMLElement).closest("[data-wikilink]");
        if (el) onOpenLink(el.getAttribute("data-wikilink") ?? "");
      }}
      onPaste={(e) => {
        const file = firstImageFile(e.clipboardData?.files);
        if (file) {
          e.preventDefault();
          void insertImageFile(file);
        }
      }}
      onDragOver={(e) => {
        if (firstImageFile(e.dataTransfer?.files)) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        const file = firstImageFile(e.dataTransfer?.files);
        if (file) {
          e.preventDefault();
          void insertImageFile(file);
        }
      }}
    >
      <EditorToolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}
