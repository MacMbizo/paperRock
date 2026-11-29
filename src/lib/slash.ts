import { Extension, type Editor } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";

export interface SlashItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  run: (editor: Editor) => void;
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: "h1", label: "Heading 1", hint: "# Large section", keywords: "h1 title", run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: "h2", label: "Heading 2", hint: "## Section", keywords: "h2 subtitle", run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: "h3", label: "Heading 3", hint: "### Subsection", keywords: "h3", run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: "bullet", label: "Bullet list", hint: "Unordered list", keywords: "ul list", run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: "numbered", label: "Numbered list", hint: "Ordered list", keywords: "ol steps", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: "todo", label: "Task list", hint: "Checkboxes", keywords: "check checkbox todo", run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: "quote", label: "Quote", hint: "Blockquote callout", keywords: "blockquote", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: "code", label: "Code block", hint: "Fenced code", keywords: "pre snippet", run: (e) => e.chain().focus().toggleCodeBlock().run() },
  {
    id: "table",
    label: "Table",
    hint: "3 × 3 table",
    keywords: "grid rows columns",
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  { id: "hr", label: "Divider", hint: "Horizontal rule", keywords: "line separator", run: (e) => e.chain().focus().setHorizontalRule().run() },
];

export function filterSlashItems(query: string): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_ITEMS;
  return SLASH_ITEMS.filter((it) => `${it.id} ${it.label} ${it.keywords}`.toLowerCase().includes(q));
}

/** Typing `/` at the start of a block or after whitespace inserts structured blocks cleanly. */
export const SlashCommand = Extension.create({
  name: "slashCommand",

  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem, SlashItem>({
        pluginKey: new PluginKey("slashCommand"),
        editor: this.editor,
        char: "/",
        allowSpaces: false,
        allow: ({ state, range }) => {
          const $from = state.doc.resolve(range.from);
          if ($from.parent.type.name === "codeBlock") return false;
          if ($from.parentOffset === 0) return true;
          const prev = state.doc.textBetween(range.from - 1, range.from);
          return /\s/.test(prev);
        },
        items: ({ query }) => filterSlashItems(query),
        command: ({ editor, range, props }) => {
          editor.chain().focus().deleteRange(range).run();
          props.run(editor);
        },
        render: () => {
          let el: HTMLDivElement | null = null;
          let items: SlashItem[] = [];
          let index = 0;
          let pick: (i: SlashItem) => void = () => {};

          const draw = () => {
            if (!el) return;
            if (items.length === 0) {
              const empty = document.createElement("div");
              empty.textContent = "No matching blocks";
              empty.style.cssText = "padding:6px 12px;color:var(--fg-dim);font-size:12px;";
              el.replaceChildren(empty);
              return;
            }
            el.replaceChildren(
              ...items.map((it, i) => {
                const row = document.createElement("div");
                row.style.cssText = `display:flex;align-items:center;justify-content:space-between;gap:14px;padding:6px 10px;cursor:pointer;border-radius:4px;${
                  i === index ? "background:var(--bg-hover);" : ""
                }`;
                const title = document.createElement("span");
                title.textContent = it.label;
                title.style.cssText = "font-size:13px;font-weight:500;";
                const hint = document.createElement("span");
                hint.textContent = it.hint;
                hint.style.cssText = "font-size:11px;color:var(--fg-dim);";
                row.append(title, hint);
                row.onmousedown = (e) => {
                  e.preventDefault();
                  pick(it);
                };
                return row;
              }),
            );
          };

          const place = (rect: (() => DOMRect | null) | null | undefined) => {
            const r = rect?.();
            if (!el || !r) return;
            const maxLeft = Math.max(8, window.innerWidth - 260);
            el.style.left = `${Math.min(r.left, maxLeft)}px`;
            if (r.bottom + 260 > window.innerHeight && r.top > 260) {
              el.style.top = `${Math.max(8, r.top - 252)}px`;
            } else {
              el.style.top = `${r.bottom + 4}px`;
            }
          };

          return {
            onStart: (p) => {
              el = document.createElement("div");
              el.style.cssText =
                "position:fixed;z-index:60;width:244px;max-height:248px;overflow:auto;padding:4px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--fg);box-shadow:0 6px 20px rgba(0,0,0,.22);";
              document.body.appendChild(el);
              items = p.items;
              index = 0;
              pick = (i) => p.command(i);
              draw();
              place(p.clientRect);
            },
            onUpdate: (p) => {
              items = p.items;
              index = Math.min(index, Math.max(items.length - 1, 0));
              pick = (i) => p.command(i);
              draw();
              place(p.clientRect);
            },
            onKeyDown: ({ event }) => {
              if (event.key === "Escape") return false;
              if (!items.length) return false;
              if (event.key === "ArrowDown") index = (index + 1) % items.length;
              else if (event.key === "ArrowUp") index = (index - 1 + items.length) % items.length;
              else if (event.key === "Enter" || event.key === "Tab") {
                pick(items[index]);
                return true;
              } else return false;
              draw();
              return true;
            },
            onExit: () => {
              el?.remove();
              el = null;
            },
          };
        },
      }),
    ];
  },
});
