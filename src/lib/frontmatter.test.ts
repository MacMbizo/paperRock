import { describe, expect, it } from "vitest";
import { joinFrontmatter, splitFrontmatter } from "./frontmatter";

describe("frontmatter", () => {
  it("returns whole text as body when there is no frontmatter", () => {
    expect(splitFrontmatter("# Hi\n")).toEqual({ data: {}, body: "# Hi\n" });
  });

  it("splits data and body, preserving key order and unknown keys", () => {
    const { data, body } = splitFrontmatter("---\nz: 1\ntitle: T\ncustom: [a, b]\n---\nBody\n");
    expect(Object.keys(data)).toEqual(["z", "title", "custom"]);
    expect(data.custom).toEqual(["a", "b"]);
    expect(body).toBe("Body\n");
  });

  it("handles CRLF", () => {
    expect(splitFrontmatter("---\r\ntitle: T\r\n---\r\nBody").body).toBe("Body");
  });

  it("keeps malformed YAML as body so nothing is lost", () => {
    const text = "---\n: : bad: [\n---\nBody\n";
    expect(splitFrontmatter(text)).toEqual({ data: {}, body: text });
  });

  it("round-trips", () => {
    const text = "---\ntitle: T\ntags:\n  - a\n  - b\n---\nBody\n";
    const { data, body } = splitFrontmatter(text);
    expect(joinFrontmatter(data, body)).toBe(text);
  });

  it("omits the block when there is no data", () => {
    expect(joinFrontmatter({}, "Body")).toBe("Body");
  });
});
