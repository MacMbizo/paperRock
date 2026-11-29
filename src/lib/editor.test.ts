// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { baseExtensions } from "./editor-extensions";
import { WikiSuggest } from "./wikisuggest";

export function roundTrip(md: string): string {
  const editor = new Editor({ extensions: baseExtensions(), content: md });
  const out = (editor.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown();
  editor.destroy();
  return out;
}

describe("editor markdown round trip", () => {
  const stable = {
    "headings and inline marks": "# Title\n\nSome **bold** and *italic* and `code` text.\n\n## Sub",
    "bullet list": "- a\n- b\n- c",
    "ordered list": "1. one\n2. two",
    "task list stays tight": "- [ ] todo\n- [x] done\n- [ ] more",
    "nested task list": "- [ ] parent\n  - [x] child",
    "code block": "```js\nconst a = 1;\n```",
    blockquote: "> quoted text",
    "rule and paragraphs": "One\n\n---\n\nTwo",
    link: "A [link](https://example.com) here.",
    image: "![Diagram](assets/arch.png)",
  };
  for (const [name, md] of Object.entries(stable)) {
    it(`keeps ${name} stable`, () => expect(roundTrip(md)).toBe(md));
  }

  it("is idempotent (second pass changes nothing)", () => {
    const once = roundTrip("- [ ] a\n- [x] b\n\nText *x*");
    expect(roundTrip(once)).toBe(once);
  });
});

describe("wiki links", () => {
  it("round-trips [[links]] exactly, with alias, heading and path", () => {
    const md = "See [[Page]] and [[Folder/Note|alias]] and [[Note#Heading]] ok";
    expect(roundTrip(md)).toBe(md);
  });

  it("works inside lists, bold and tasks", () => {
    const md = "- [ ] read [[A]]\n- [x] also [[D]]\n\nText\n\n- **bold [[B]]**\n- plain [[C|c]]";
    expect(roundTrip(md)).toBe(md);
  });

  it("leaves code and unmatched brackets alone", () => {
    expect(roundTrip("`[[not a link]]`")).toBe("`[[not a link]]`");
    expect(roundTrip("```\n[[also not]]\n```")).toBe("```\n[[also not]]\n```");
    expect(roundTrip("a [[unclosed link")).toContain("unclosed link");
  });

  it("autocomplete extension loads and the node it inserts serialises as [[target]]", () => {
    const e = new Editor({ extensions: [...baseExtensions(), WikiSuggest.configure({ getPaths: () => ["a.md"] })], content: "hello" });
    e.commands.insertContentAt(e.state.doc.content.size - 1, [
      { type: "text", text: " " },
      { type: "wikiLink", attrs: { target: "work/Plan", label: "" } },
      { type: "text", text: " end" },
    ]);
    const md = (e.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown();
    expect(md).toBe("hello [[work/Plan]] end");
    e.destroy();
  });

  it("is idempotent for repeated parses in one editor session", () => {
    const e = new Editor({ extensions: baseExtensions(), content: "[[A]]" });
    for (let i = 0; i < 3; i++) e.commands.setContent("x [[B]] y");
    const md = (e.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown();
    expect(md).toBe("x [[B]] y");
    e.destroy();
  });
});
