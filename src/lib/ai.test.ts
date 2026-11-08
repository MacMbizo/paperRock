import { describe, expect, it } from "vitest";
import { ALL, applyProposal, categoryNames, changes, mergeTags } from "./ai";

const p = { summary: "New summary", tags: ["rust", "Tauri"], category: "Work" };

describe("ai proposals", () => {
  it("merges tags without duplicates (case-insensitive) keeping order", () => {
    expect(mergeTags(["Rust", "x"], ["rust", "tauri"])).toEqual(["Rust", "x", "tauri"]);
    expect(mergeTags(undefined, ["a"])).toEqual(["a"]);
    expect(mergeTags("solo", ["b"])).toEqual(["solo", "b"]);
  });

  it("lists only real changes", () => {
    expect(changes({ summary: "New summary", tags: ["rust", "tauri"], category: "Work" }, p)).toEqual([]);
    expect(changes({}, p).map((c) => c.key)).toEqual(["summary", "tags", "category"]);
  });

  it("applies only the approved parts and keeps other keys", () => {
    const data = { title: "T", status: "todo" };
    const out = applyProposal(data, p, { summary: true, tags: false, category: false });
    expect(out).toEqual({ title: "T", status: "todo", summary: "New summary" });
    expect(Object.keys(applyProposal(data, p, ALL))).toEqual(["title", "status", "summary", "tags", "category"]);
  });

  it("never overwrites with empty suggestions", () => {
    const out = applyProposal({ summary: "keep", category: "Home" }, { summary: "", tags: [], category: "" }, ALL);
    expect(out).toEqual({ summary: "keep", category: "Home" });
  });

  it("collects folder names for categories", () => {
    const tree = [
      { name: "a", path: "a", is_dir: true, has_schema: false, children: [{ name: "b", path: "a/b", is_dir: true, has_schema: false, children: [] }] },
      { name: "n.md", path: "n.md", is_dir: false, has_schema: false, children: [] },
    ];
    expect(categoryNames(tree)).toEqual(["a", "b"]);
  });
});
