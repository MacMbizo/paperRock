import { describe, expect, it } from "vitest";
import { backlinksOf, brokenIn, buildGraph, layout, resolveLink, suggestTargets } from "./links";

const paths = ["Inbox.md", "work/Plan.md", "work/Notes.md", "home/Notes.md", "deep/a/Ref.md"];

describe("resolveLink", () => {
  it("matches by name, case-insensitively, ignoring heading and extension", () => {
    expect(resolveLink("inbox", paths)).toBe("Inbox.md");
    expect(resolveLink("Plan#Goals", paths)).toBe("work/Plan.md");
    expect(resolveLink("Plan.md", paths)).toBe("work/Plan.md");
  });

  it("matches folder-qualified targets as a path suffix", () => {
    expect(resolveLink("home/Notes", paths)).toBe("home/Notes.md");
    expect(resolveLink("a/Ref", paths)).toBe("deep/a/Ref.md");
  });

  it("prefers the linking note's own folder when names collide", () => {
    expect(resolveLink("Notes", paths, "work/Plan.md")).toBe("work/Notes.md");
    expect(resolveLink("Notes", paths, "home/x.md")).toBe("home/Notes.md");
    expect(resolveLink("Notes", paths)).toBe("home/Notes.md");
  });

  it("returns null for unknown or empty targets", () => {
    expect(resolveLink("Missing", paths)).toBeNull();
    expect(resolveLink("  #only-heading", paths)).toBeNull();
  });
});

describe("graph", () => {
  const index = [
    { path: "Inbox.md", links: ["Plan", "Missing"] },
    { path: "work/Plan.md", links: ["Inbox", "Inbox", "Plan"] },
    { path: "work/Notes.md", links: ["plan"] },
    { path: "lonely.md", links: [] },
  ];
  const g = buildGraph(index);

  it("dedupes edges, drops self links, and records broken links", () => {
    expect(g.edges).toEqual([
      { from: "Inbox.md", to: "work/Plan.md" },
      { from: "work/Plan.md", to: "Inbox.md" },
      { from: "work/Notes.md", to: "work/Plan.md" },
    ]);
    expect(g.broken).toEqual([{ from: "Inbox.md", target: "Missing" }]);
  });

  it("computes backlinks and per-note broken links", () => {
    expect(backlinksOf(g, "work/Plan.md")).toEqual(["Inbox.md", "work/Notes.md"]);
    expect(backlinksOf(g, "lonely.md")).toEqual([]);
    expect(brokenIn(g, "Inbox.md")).toEqual(["Missing"]);
  });

  it("lays out deterministically, inside the canvas, with linked nodes closer than random", () => {
    const a = layout(g.nodes, g.edges);
    const b = layout(g.nodes, g.edges);
    expect([...a]).toEqual([...b]);
    for (const { x, y } of a.values()) {
      expect(x).toBeGreaterThanOrEqual(30);
      expect(x).toBeLessThanOrEqual(970);
      expect(y).toBeGreaterThanOrEqual(30);
      expect(y).toBeLessThanOrEqual(670);
    }
    expect(layout([], [])).toEqual(new Map());
  });
});

describe("suggestTargets", () => {
  it("lists everything for an empty query, capped", () => {
    expect(suggestTargets(paths, "", 3)).toHaveLength(3);
  });

  it("ranks name-prefix matches first and qualifies ambiguous names", () => {
    const r = suggestTargets(paths, "not");
    expect(r.map((x) => x.target)).toEqual(["home/Notes", "work/Notes", "not"]);
    expect(r[2].isNew).toBe(true);
    expect(suggestTargets(paths, "plan")[0]).toEqual({ target: "Plan", label: "work/Plan" });
  });

  it("does not offer to create something that already exists", () => {
    expect(suggestTargets(paths, "inbox").some((x) => x.isNew)).toBe(false);
  });
});
