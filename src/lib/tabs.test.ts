// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { addTab, closeTab, dropUnder, isUnder, loadSavedTabs, remapTabs, renameUnder, restoreTabs, saveTabs } from "./tabs";

afterEach(() => localStorage.clear());

describe("isUnder / dropUnder", () => {
  it("matches the path itself and folder contents only", () => {
    expect(isUnder("foo", "foo")).toBe(true);
    expect(isUnder("foo/a.md", "foo")).toBe(true);
    expect(isUnder("foobar.md", "foo")).toBe(false);
    expect(isUnder("a/foo/b.md", "foo")).toBe(false);
  });

  it("drops deleted notes and folders from the tabs", () => {
    expect(dropUnder(["foo.md", "foobar.md", "docs/a.md", "docs/b.md"], "docs")).toEqual(["foo.md", "foobar.md"]);
    expect(dropUnder(["foo", "foobar.md"], "foo")).toEqual(["foobar.md"]);
  });
});

describe("tabs", () => {
  it("adds each note once", () => {
    expect(addTab(["a"], "b")).toEqual(["a", "b"]);
    const t = ["a"];
    expect(addTab(t, "a")).toBe(t);
  });

  it("activates the right neighbour, then the left, when the active tab closes", () => {
    expect(closeTab(["a", "b", "c"], "b", "b")).toEqual({ tabs: ["a", "c"], next: "c" });
    expect(closeTab(["a", "b", "c"], "c", "c")).toEqual({ tabs: ["a", "b"], next: "b" });
    expect(closeTab(["a"], "a", "a")).toEqual({ tabs: [], next: null });
  });

  it("keeps the active note when an inactive tab closes or the tab is unknown", () => {
    expect(closeTab(["a", "b", "c"], "a", "c")).toEqual({ tabs: ["b", "c"], next: "c" });
    expect(closeTab(["a"], "zzz", "a")).toEqual({ tabs: ["a"], next: "a" });
    expect(closeTab(["a", "b"], "a", null)).toEqual({ tabs: ["b"], next: null });
  });
});

describe("restoreTabs / storage", () => {
  const exists = (p: string) => p !== "gone.md";

  it("keeps only existing, unique, string tabs and a valid active tab", () => {
    expect(restoreTabs({ tabs: ["a.md", "gone.md", "a.md", 5, "b.md"], active: "b.md" }, exists)).toEqual({ tabs: ["a.md", "b.md"], active: "b.md" });
    expect(restoreTabs({ tabs: ["a.md"], active: "gone.md" }, exists)).toEqual({ tabs: ["a.md"], active: "a.md" });
  });

  it("copes with garbage", () => {
    for (const bad of [null, undefined, 3, "x", { tabs: "no" }]) expect(restoreTabs(bad, exists)).toEqual({ tabs: [], active: null });
  });

  it("round-trips per workspace and survives corrupt storage", () => {
    saveTabs("C:/ws1", { tabs: ["a.md"], active: "a.md" });
    expect(loadSavedTabs("C:/ws1")).toEqual({ tabs: ["a.md"], active: "a.md" });
    expect(loadSavedTabs("C:/ws2")).toBeNull();
    localStorage.setItem("paperrock.tabs.C:/ws3", "{oops");
    expect(loadSavedTabs("C:/ws3")).toBeNull();
  });
});

describe("renameUnder / remapTabs", () => {
  it("updates exact and nested paths without touching sibling prefixes", () => {
    expect(renameUnder("foo.md", "foo.md", "bar.md")).toBe("bar.md");
    expect(renameUnder("docs/a.md", "docs", "archive")).toBe("archive/a.md");
    expect(renameUnder("docs-extra/a.md", "docs", "archive")).toBe("docs-extra/a.md");
    expect(remapTabs(["docs/a.md", "other.md", "docs/b.md"], "docs", "archive")).toEqual([
      "archive/a.md",
      "other.md",
      "archive/b.md",
    ]);
  });
});
