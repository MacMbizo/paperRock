import { describe, expect, it } from "vitest";
import { formatWiki, parseWikiInner } from "./wikilink";

describe("wikilink helpers", () => {
  it("parses target and label", () => {
    expect(parseWikiInner("Page")).toEqual({ target: "Page", label: "" });
    expect(parseWikiInner(" Folder/Note#H | Shown ")).toEqual({ target: "Folder/Note#H", label: "Shown" });
  });
  it("formats back", () => {
    expect(formatWiki("A", "")).toBe("[[A]]");
    expect(formatWiki("A", "b")).toBe("[[A|b]]");
  });
});
