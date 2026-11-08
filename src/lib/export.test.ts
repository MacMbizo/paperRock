// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { markdownToDocx, markdownToHtml, noteToHtmlDocument, stripWikiLinks } from "./export";
import { convertForImport, docxToMarkdown, htmlToMarkdown, htmlTitle, importKind, noteNameFrom, uniquePath } from "./import";

const toArrayBuffer = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe("stripWikiLinks", () => {
  it("shows the alias or target and leaves code alone", () => {
    expect(stripWikiLinks("See [[Plan]] and [[Folder/Note|the note]] and [[A#Head]].")).toBe("See Plan and the note and A.");
    expect(stripWikiLinks("`[[keep]]` and [[go]]")).toBe("`[[keep]]` and go");
    expect(stripWikiLinks("```\n[[keep]]\n```\n[[x]]")).toBe("```\n[[keep]]\n```\nx");
  });
});

describe("html export", () => {
  it("renders markdown, task lists and tables", () => {
    const html = markdownToHtml("# T\n\n- [x] done\n- [ ] todo\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n**bold** [[Link]]");
    expect(html).toContain("<h1>T</h1>");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("<table>");
    expect(html).toContain("<strong>bold</strong> Link");
  });

  it("does not let note content inject HTML", () => {
    const html = markdownToHtml("<script>alert(1)</script> <b>x</b>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("builds a standalone page with escaped title and a properties list", () => {
    const doc = noteToHtmlDocument("A & <B>", "---\ntitle: T\ntags:\n  - a\n  - b\nempty: ''\n---\nBody");
    expect(doc).toContain("<title>A &amp; &lt;B&gt;</title>");
    expect(doc).toContain("<dt>tags</dt><dd>a, b</dd>");
    expect(doc).not.toContain("<dt>empty</dt>");
    expect(doc).toContain("<p>Body</p>");
  });
});

describe("docx export + import round trip", () => {
  const md = [
    "# Title",
    "",
    "Intro with **bold**, *italic* and a [link](https://example.com).",
    "",
    "## Section",
    "",
    "- one",
    "- two",
    "  - nested",
    "",
    "1. first",
    "2. second",
    "",
    "| a | b |",
    "|---|---|",
    "| 1 | 2 |",
    "",
    "> quoted",
    "",
    "```",
    "code line",
    "```",
  ].join("\n");

  it("produces a valid docx whose content survives re-import", async () => {
    const bytes = await markdownToDocx(md);
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // zip header "PK"
    const back = await docxToMarkdown(toArrayBuffer(bytes));
    expect(back).toContain("# Title");
    expect(back).toContain("## Section");
    expect(back).toMatch(/\*\*bold\*\*/);
    expect(back).toMatch(/\*italic\*/);
    expect(back).toContain("[link](https://example.com)");
    expect(back).toMatch(/-\s+one/);
    expect(back).toMatch(/-\s+two/);
    expect(back).toMatch(/1\.\s+first/);
    expect(back).toMatch(/\|\s*\**a\**\s*\|\s*\**b\**\s*\|\n\|\s*---\s*\|\s*---\s*\|\n\|\s*1\s*\|\s*2\s*\|/);
    expect(back).toContain("code line");
    expect(back).toContain("quoted");
  });

  it("handles empty input and task lists", async () => {
    expect((await markdownToDocx("")).length).toBeGreaterThan(100);
    const back = await docxToMarkdown(toArrayBuffer(await markdownToDocx("- [x] done\n- [ ] todo")));
    expect(back).toContain("\u2611 done");
    expect(back).toContain("\u2610 todo");
  });
});

describe("import helpers", () => {
  it("converts html pages and fragments", () => {
    const html = "<html><head><title>Page Title</title><style>p{}</style></head><body><h2>Head</h2><p>Hi <b>there</b></p><img src='x.png'><ul><li>a</li><li>b</li></ul></body></html>";
    const md = htmlToMarkdown(html);
    expect(md).toContain("## Head");
    expect(md).toContain("Hi **there**");
    expect(md).toMatch(/-\s+a/);
    expect(md).not.toContain("Page Title");
    expect(md).not.toContain("x.png");
    expect(htmlTitle(html)).toBe("Page Title");
    expect(htmlTitle("<p>x</p>")).toBeNull();
  });

  it("makes safe note names and unique paths", () => {
    expect(noteNameFrom("C:\\docs\\Q3: plan/draft?.docx")).toBe("draft");
    expect(noteNameFrom("a<b>c|d.docx")).toBe("a b c d");
    expect(noteNameFrom("...")).toBe("Untitled");
    expect(noteNameFrom("x".repeat(200) + ".md").length).toBe(80);
    expect(uniquePath("Imported", "Plan", [])).toBe("Imported/Plan.md");
    expect(uniquePath("Imported", "Plan", ["imported/plan.md", "Imported/Plan 2.md"])).toBe("Imported/Plan 3.md");
    expect(uniquePath("", "N", ["N.md"])).toBe("N 2.md");
  });

  it("classifies and converts files by type", async () => {
    expect(["a.DOCX", "b.htm", "c.md", "d.txt", "e.pdf"].map(importKind)).toEqual(["docx", "html", "markdown", "markdown", "unsupported"]);
    const enc = new TextEncoder();
    const r = await convertForImport("notes.md", toArrayBuffer(enc.encode("# Hi\n")));
    expect(r).toEqual({ name: "notes", markdown: "# Hi\n" });
    const h = await convertForImport("x.html", toArrayBuffer(enc.encode("<title>My Page</title><p>t</p>")));
    expect(h.name).toBe("My Page");
    await expect(convertForImport("a.pdf", new ArrayBuffer(0))).rejects.toThrow(/unsupported/);
  });
});
