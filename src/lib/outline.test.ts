import { describe, expect, it } from "vitest";
import { extractOutline, wordStats } from "./outline";

describe("extractOutline", () => {
  it("extracts H1-H3 headings outside code blocks and strips inline syntax", () => {
    const md = [
      "# Top Title",
      "",
      "Some **prose** here.",
      "```md",
      "# Not a heading",
      "```",
      "## **Section** `One` ###",
      "#### Too deep",
      "### [Sub](https://example.com) *part*",
    ].join("\n");

    expect(extractOutline(md)).toEqual([
      { level: 1, text: "Top Title", index: 0 },
      { level: 2, text: "Section One", index: 1 },
      { level: 3, text: "Sub part", index: 2 },
    ]);
  });
});

describe("wordStats", () => {
  it("counts words and estimates reading time", () => {
    expect(wordStats("")).toEqual({ words: 0, minutes: 0 });
    expect(wordStats("# Title\n\nHello **world** here.")).toEqual({ words: 4, minutes: 1 });
    const longText = Array.from({ length: 440 }, () => "word").join(" ");
    expect(wordStats(longText)).toEqual({ words: 440, minutes: 2 });
  });
});
