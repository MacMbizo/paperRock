import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { suggestTargets, type Suggestion as Item } from "./links";

/**
 * Typing `[[` opens a list of notes; Enter/Tab or a click inserts the link node.
 * Plain DOM popup (no React) so it can live inside the editor plugin lifecycle.
 */
export const WikiSuggest = Extension.create<{ getPaths: () => string[] }>({
  name: "wikiSuggest",

  addOptions() {
    return { getPaths: () => [] };
  },

  addProseMirrorPlugins() {
    const getPaths = this.options.getPaths;
    return [
      Suggestion<Item, Item>({
        pluginKey: new PluginKey("wikiSuggest"),
        editor: this.editor,
        char: "[[",
        allowSpaces: true,
        items: ({ query }) => suggestTargets(getPaths(), query),
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [{ type: "wikiLink", attrs: { target: props.target, label: "" } }, { type: "text", text: " " }])
            .run();
        },
        render: () => {
          let el: HTMLDivElement | null = null;
          let items: Item[] = [];
          let index = 0;
          let pick: (i: Item) => void = () => {};

          const draw = () => {
            if (!el) return;
            el.replaceChildren(
              ...items.map((it, i) => {
                const row = document.createElement("div");
                row.textContent = it.label;
                row.style.cssText = `padding:4px 10px;cursor:pointer;white-space:nowrap;${it.isNew ? "font-style:italic;" : ""}${i === index ? "background:var(--bg-hover);" : ""}`;
                row.onmousedown = (e) => {
                  e.preventDefault();
                  pick(it);
                };
                return row;
              }),
            );
            if (items.length === 0) el.textContent = "No matching notes";
          };

          const place = (rect: (() => DOMRect | null) | null | undefined) => {
            const r = rect?.();
            if (!el || !r) return;
            el.style.left = `${r.left}px`;
            el.style.top = `${r.bottom + 4}px`;
          };

          return {
            onStart: (p) => {
              el = document.createElement("div");
              el.style.cssText =
                "position:fixed;z-index:60;min-width:200px;max-height:240px;overflow:auto;font-size:14px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--fg);box-shadow:0 4px 16px rgba(0,0,0,.25);";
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
