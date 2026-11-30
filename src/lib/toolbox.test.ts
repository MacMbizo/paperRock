import { describe, expect, it } from "vitest";
import type { HubResource, LibraryItem } from "./ipc";
import { normalizeStackName, summarizePlaybooksByStack, unifiedStackCounts } from "./toolbox";

const lib = (over: Partial<LibraryItem>): LibraryItem => ({
  kind: "skills",
  name: "sample-skill",
  description: "Helpful skill",
  tools: [],
  model: "",
  body: "Body.",
  path: "skills/sample-skill/SKILL.md",
  source: "vault",
  tags: [],
  updated: "2026-11-30",
  origin: "imported",
  source_repo: "",
  source_commit: "",
  category: "General",
  pinned: false,
  synthesized: false,
  created: "",
  revision: 1,
  argument_hint: "",
  ...over,
});

const hub = (over: Partial<HubResource>): HubResource => ({
  slug: "sample-kit",
  name: "Sample Kit",
  kind: "tool",
  stack: "General",
  stack_locked: false,
  role: "",
  description: "Toolkit",
  repo: "https://github.com/org/sample-kit",
  commit: "abc",
  install_cmd: "",
  run_cmd: "",
  tags: [],
  pinned: false,
  cached: true,
  subitems: [],
  safety_flags: [],
  updated: "2026-11-30",
  body: "",
  ...over,
});

describe("unified toolbox helpers", () => {
  it("normalizes legacy Web UI Craft stacks into UI & Design and sorts General last", () => {
    expect(normalizeStackName("Web UI Craft")).toBe("UI & Design");
    expect(normalizeStackName("")).toBe("General");

    const counts = unifiedStackCounts(
      [
        lib({ name: "a11y", category: "UI & Design" }),
        lib({ name: "sec", category: "Security & Compliance" }),
        lib({ name: "misc", category: "" }),
      ],
      [
        hub({
          slug: "react-bits",
          stack: "Web UI Craft",
          subitems: [{ name: "dock", title: "Dock", description: "", rel_path: "Dock.tsx", tags: [] }],
        }),
      ],
    );

    expect(counts).toEqual([
      { stack: "UI & Design", total: 2, playbooks: 1, toolkits: 1, subitems: 1 },
      { stack: "Security & Compliance", total: 1, playbooks: 1, toolkits: 0, subitems: 0 },
      { stack: "General", total: 1, playbooks: 1, toolkits: 0, subitems: 0 },
    ]);
  });

  it("summarizes smart-ingested playbooks by domain stack", () => {
    expect(
      summarizePlaybooksByStack([
        { kind: "skills", name: "a", stack: "Data & Research" },
        { kind: "commands", name: "b", stack: "Security & Compliance" },
        { kind: "skills", name: "c", stack: "Data & Research" },
      ]),
    ).toEqual([
      { stack: "Data & Research", count: 2 },
      { stack: "Security & Compliance", count: 1 },
    ]);
  });
});
