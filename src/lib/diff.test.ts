import { describe, expect, it } from "vitest";
import { changed, lineDiff } from "./diff";

describe("lineDiff", () => {
  it("reports no change for identical text", () => {
    const d = lineDiff("a\nb", "a\nb");
    expect(changed(d)).toBe(false);
    expect(d.map((l) => l.text)).toEqual(["a", "b"]);
  });

  it("marks additions and deletions in order", () => {
    expect(lineDiff("a\nb\nc", "a\nx\nc\nd")).toEqual([
      { type: "same", text: "a" },
      { type: "del", text: "b" },
      { type: "add", text: "x" },
      { type: "same", text: "c" },
      { type: "add", text: "d" },
    ]);
  });

  it("handles empty sides", () => {
    expect(lineDiff("", "a").some((l) => l.type === "add")).toBe(true);
    expect(lineDiff("a", "").some((l) => l.type === "del")).toBe(true);
  });

  it("falls back to replace-all for huge inputs instead of freezing", () => {
    const big = Array.from({ length: 50 }, (_, i) => `l${i}`).join("\n");
    const d = lineDiff(big, big + "\nz", 10);
    expect(d.filter((l) => l.type === "same")).toHaveLength(0);
  });
});
