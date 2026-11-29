// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { baseExtensions } from "./editor-extensions";
import { SLASH_ITEMS, SlashCommand, filterSlashItems } from "./slash";
import { WikiSuggest } from "./wikisuggest";

describe("slash commands", () => {
  it("filters blocks by label, id, and keywords", () => {
    expect(filterSlashItems("").length).toBe(SLASH_ITEMS.length);
    expect(filterSlashItems("todo").map((i) => i.id)).toEqual(["todo"]);
    expect(filterSlashItems("grid").map((i) => i.id)).toEqual(["table"]);
    expect(filterSlashItems("heading").map((i) => i.id)).toEqual(["h1", "h2", "h3"]);
    expect(filterSlashItems("zzz")).toEqual([]);
  });

  it("loads alongside WikiSuggest without ProseMirror PluginKey conflicts", () => {
    const editor = new Editor({
      extensions: [...baseExtensions(), WikiSuggest.configure({ getPaths: () => ["a.md"] }), SlashCommand],
      content: "hello",
    });
    expect(editor.isDestroyed).toBe(false);
    editor.destroy();
  });
});
