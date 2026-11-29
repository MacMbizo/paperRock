import { Node } from "@tiptap/core";
import * as ipc from "./ipc";

const dataUrlCache = new Map<string, string>();
const esc = (s: string) => s.replace(/[\r\n]/g, " ");

const isRemoteOrData = (src: string) => /^(https?:|data:|blob:)/i.test(src);

async function resolveAssetSrc(src: string): Promise<string | null> {
  if (!src) return null;
  if (isRemoteOrData(src)) return src;
  const hit = dataUrlCache.get(src);
  if (hit) return hit;
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return null;
  try {
    const url = await ipc.readAssetDataUrl(src);
    dataUrlCache.set(src, url);
    return url;
  } catch {
    return null;
  }
}

/**
 * Markdown image node supporting relative workspace assets (`assets/*.png`) via Tauri IPC
 * while round-tripping clean standard `![alt](src)` markdown.
 */
export const LocalImage = Node.create({
  name: "image",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: "" },
      alt: { default: "" },
    };
  },

  parseHTML() {
    return [
      {
        tag: "img[src]",
        getAttrs: (el) => ({
          src: (el as HTMLElement).getAttribute("src") ?? "",
          alt: (el as HTMLElement).getAttribute("alt") ?? "",
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ["img", HTMLAttributes];
  },

  addNodeView() {
    return ({ node }) => {
      const wrap = document.createElement("span");
      wrap.className = "local-image";
      const img = document.createElement("img");
      const src = String(node.attrs.src ?? "");
      const alt = String(node.attrs.alt ?? "");
      img.alt = alt;
      img.className = "local-image-img";
      if (isRemoteOrData(src)) {
        img.src = src;
      } else {
        void resolveAssetSrc(src).then((resolved) => {
          if (resolved) img.src = resolved;
          else wrap.setAttribute("data-missing", alt || src);
        });
      }
      wrap.appendChild(img);
      return { dom: wrap };
    };
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: { write: (s: string) => void }, node: { attrs: { src?: string; alt?: string } }) {
          const alt = esc(String(node.attrs.alt ?? ""));
          const src = esc(String(node.attrs.src ?? ""));
          state.write(`![${alt}](${src})`);
        },
        parse: {},
      },
    };
  },
});
