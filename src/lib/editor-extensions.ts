import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { TableKit } from "@tiptap/extension-table";
import { Markdown } from "tiptap-markdown";
import { LocalImage } from "./localImage";
import { WikiLink } from "./wikilink";

/**
 * tiptap-markdown only marks bullet/ordered lists as "tight", so task lists were saved with a blank
 * line between items. This gives task lists the same `tight` attribute.
 */
const TightTaskLists = Extension.create({
  name: "tightTaskLists",
  addGlobalAttributes() {
    return [
      {
        types: ["taskList"],
        attributes: {
          tight: {
            default: true,
            parseHTML: (el: HTMLElement) => el.getAttribute("data-tight") === "true" || !el.querySelector("p"),
            renderHTML: (attrs: Record<string, unknown>) => ({ "data-tight": attrs.tight ? "true" : null }),
          },
        },
      },
    ];
  },
});

/** Extensions shared by the app editor and the round-trip tests (no placeholder: that is UI-only). */
export const baseExtensions = () => [
  StarterKit,
  TaskList,
  TaskItem.configure({ nested: true }),
  TightTaskLists,
  LocalImage,
  WikiLink,
  TableKit.configure({ table: { resizable: false } }),
  Markdown.configure({ html: false, tightLists: true, bulletListMarker: "-", linkify: true }),
];
