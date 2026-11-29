import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import { askText } from "../lib/dialogs";
import { useStore } from "../store";
import { Icon } from "./icons";

interface ToolbarPos {
  left: number;
  top: number;
  isBold: boolean;
  isItalic: boolean;
  isStrike: boolean;
  isCode: boolean;
  isH2: boolean;
  isH3: boolean;
  isQuote: boolean;
  isLink: boolean;
}

/** Floating selection toolbar anchored above selected text in the editor. */
export function EditorToolbar({ editor }: { editor: Editor | null }) {
  const [state, setState] = useState<ToolbarPos | null>(null);
  const current = useStore((s) => s.current);
  const hasMemory = useStore((s) => !!s.memoryDigest);
  const openPromoteMemory = useStore((s) => s.openPromoteMemory);

  useEffect(() => {
    if (!editor) return;
    const sync = () => {
      if (editor.isDestroyed || !editor.isFocused) {
        setState(null);
        return;
      }
      const { selection } = editor.state;
      if (selection.empty || editor.isActive("codeBlock")) {
        setState(null);
        return;
      }
      const domSel = window.getSelection();
      if (!domSel || domSel.rangeCount === 0) {
        setState(null);
        return;
      }
      const rect = domSel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setState(null);
        return;
      }
      const cx = rect.left + rect.width / 2;
      const left = Math.max(150, Math.min(window.innerWidth - 150, cx));
      const top = rect.top > 56 ? rect.top - 8 : rect.bottom + 44;
      setState({
        left,
        top,
        isBold: editor.isActive("bold"),
        isItalic: editor.isActive("italic"),
        isStrike: editor.isActive("strike"),
        isCode: editor.isActive("code"),
        isH2: editor.isActive("heading", { level: 2 }),
        isH3: editor.isActive("heading", { level: 3 }),
        isQuote: editor.isActive("blockquote"),
        isLink: editor.isActive("link"),
      });
    };
    const clear = () => setState(null);
    editor.on("selectionUpdate", sync);
    editor.on("transaction", sync);
    editor.on("blur", clear);
    return () => {
      editor.off("selectionUpdate", sync);
      editor.off("transaction", sync);
      editor.off("blur", clear);
    };
  }, [editor]);

  if (!editor || !state) return null;

  const btn = (active: boolean, label: string, onClick: () => void, content: React.ReactNode) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      className="px-2 py-1 rounded text-xs hover:bg-[var(--bg-hover)] inline-flex items-center justify-center"
      style={{
        background: active ? "var(--bg-hover)" : undefined,
        color: active ? "var(--accent)" : "var(--fg)",
      }}
    >
      {content}
    </button>
  );

  const toggleLink = async () => {
    if (state.isLink) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const prev = String((editor.getAttributes("link") as { href?: string }).href ?? "");
    const url = await askText({ title: "Add link", initial: prev, placeholder: "https://…", confirmLabel: "Apply" });
    if (url && url.trim()) {
      editor.chain().focus().setLink({ href: url.trim() }).run();
    }
  };

  return (
    <div
      role="toolbar"
      aria-label="Text formatting"
      className="fixed z-40 -translate-x-1/2 -translate-y-full flex items-center gap-0.5 rounded-lg border px-1 py-0.5 shadow-lg"
      style={{ left: state.left, top: state.top, background: "var(--bg)", borderColor: "var(--border)" }}
    >
      {btn(state.isBold, "Bold", () => editor.chain().focus().toggleBold().run(), <Icon name="bold" size={13} />)}
      {btn(state.isItalic, "Italic", () => editor.chain().focus().toggleItalic().run(), <Icon name="italic" size={13} />)}
      {btn(state.isStrike, "Strikethrough", () => editor.chain().focus().toggleStrike().run(), <Icon name="strikethrough" size={13} />)}
      {btn(state.isCode, "Inline code", () => editor.chain().focus().toggleCode().run(), <Icon name="code" size={13} />)}
      <span className="mx-0.5 h-3.5 border-l" style={{ borderColor: "var(--border)" }} aria-hidden="true" />
      {btn(state.isH2, "Heading 2", () => editor.chain().focus().toggleHeading({ level: 2 }).run(), <span className="font-semibold">H2</span>)}
      {btn(state.isH3, "Heading 3", () => editor.chain().focus().toggleHeading({ level: 3 }).run(), <span className="font-semibold">H3</span>)}
      {btn(state.isQuote, "Quote", () => editor.chain().focus().toggleBlockquote().run(), <Icon name="quote" size={13} />)}
      {btn(state.isLink, "Link", () => void toggleLink(), <Icon name="link" size={13} />)}
      {hasMemory && current && (
        <>
          <span className="mx-0.5 h-3.5 border-l" style={{ borderColor: "var(--border)" }} aria-hidden="true" />
          <button
            type="button"
            title="Save selection as Agent memory"
            aria-label="Save selection as Agent memory"
            onMouseDown={(e) => {
              e.preventDefault();
              const { from, to } = editor.state.selection;
              const text = editor.state.doc.textBetween(from, to, "\n").trim();
              if (text) openPromoteMemory(current, text);
            }}
            className="px-2 py-1 rounded text-xs hover:bg-[var(--bg-hover)] inline-flex items-center gap-1"
            style={{ color: "var(--fg)" }}
          >
            <Icon name="memory" size={13} />
            <span>Remember</span>
          </button>
        </>
      )}
    </div>
  );
}
