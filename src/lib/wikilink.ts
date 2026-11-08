import { Node, nodeInputRule } from "@tiptap/core";

export interface WikiTarget {
  target: string;
  label: string;
}

/** Split the inside of `[[...]]` into target and optional alias: `Folder/Note#Heading|Shown text`. */
export function parseWikiInner(inner: string): WikiTarget {
  const i = inner.indexOf("|");
  const target = (i < 0 ? inner : inner.slice(0, i)).trim();
  const label = i < 0 ? "" : inner.slice(i + 1).trim();
  return { target, label };
}

export const formatWiki = (target: string, label: string): string => `[[${target}${label ? "|" + label : ""}]]`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const registered = new WeakSet<object>();

/**
 * Inline `[[target|label]]` node. Stored in markdown exactly as written (tiptap-markdown would otherwise
 * escape the brackets and corrupt existing links on save).
 */
export const WikiLink = Node.create({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return { target: { default: "" }, label: { default: "" } };
  },

  parseHTML() {
    return [
      {
        tag: "span[data-wikilink]",
        getAttrs: (el) => ({
          target: (el as HTMLElement).getAttribute("data-wikilink") ?? "",
          label: (el as HTMLElement).getAttribute("data-label") ?? "",
        }),
      },
    ];
  },

  renderHTML({ node }) {
    return ["span", { "data-wikilink": node.attrs.target, "data-label": node.attrs.label, class: "wikilink" }, node.attrs.label || node.attrs.target];
  },

  addInputRules() {
    return [
      nodeInputRule({
        find: /\[\[([^[\]\n]+)\]\]$/,
        type: this.type,
        getAttributes: (m) => parseWikiInner(m[1]),
      }),
    ];
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: { write: (s: string) => void }, node: { attrs: WikiTarget }) {
          state.write(formatWiki(node.attrs.target, node.attrs.label));
        },
        parse: {
          setup(md: {
            inline: { ruler: { before: (name: string, rule: string, fn: (state: any, silent: boolean) => boolean) => void } };
            renderer: { rules: Record<string, unknown> };
          }) {
            if (registered.has(md)) return;
            registered.add(md);
            md.inline.ruler.before("link", "wikilink", (state, silent) => {
              const src: string = state.src;
              const pos: number = state.pos;
              if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
              const end = src.indexOf("]]", pos + 2);
              if (end < 0) return false;
              const inner = src.slice(pos + 2, end);
              if (!inner.trim() || inner.includes("\n") || inner.includes("[")) return false;
              if (!silent) state.push("wikilink", "", 0).content = inner;
              state.pos = end + 2;
              return true;
            });
            md.renderer.rules.wikilink = (tokens: { content: string }[], i: number) => {
              const { target, label } = parseWikiInner(tokens[i].content);
              return `<span data-wikilink="${esc(target)}" data-label="${esc(label)}">${esc(label || target)}</span>`;
            };
          },
        },
      },
    };
  },
});
