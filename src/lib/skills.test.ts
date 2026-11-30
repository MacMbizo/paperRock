import { describe, expect, it } from "vitest";
import type { LibraryItem } from "./ipc";
import {
  categoryCounts,
  groupSkillsByCategory,
  kindLabel,
  kindSingular,
  matchesSkillQuery,
  mcpCallFor,
  sortSkills,
  synthesizedGrowthStats,
} from "./skills";

const skill = (over: Partial<LibraryItem>): LibraryItem => ({
  kind: "skills",
  name: "sample-skill",
  description: "Helpful skill",
  tools: [],
  model: "",
  body: "Instructions",
  path: "skills/sample-skill/SKILL.md",
  source: "vault",
  tags: [],
  updated: "2026-11-29",
  origin: "user",
  source_repo: "",
  source_commit: "",
  category: "General",
  pinned: false,
  synthesized: false,
  created: "2026-11-29",
  revision: 1,
  argument_hint: "",
  ...over,
});

describe("skills categorization and ordering", () => {
  it("counts categories by frequency with General last", () => {
    const counts = categoryCounts([
      skill({ name: "a", category: "General" }),
      skill({ name: "b", category: "General" }),
      skill({ name: "c", category: "UI & Design" }),
      skill({ name: "d", category: "Security & Compliance" }),
      skill({ name: "e", category: "Security & Compliance" }),
    ]);
    expect(counts).toEqual([
      { category: "Security & Compliance", count: 2 },
      { category: "UI & Design", count: 1 },
      { category: "General", count: 2 },
    ]);
  });

  it("sorts by pinned, updated, linked count, and reverse name", () => {
    const a = skill({ name: "alpha", updated: "2026-11-01", pinned: false });
    const b = skill({ name: "beta", updated: "2026-11-29", pinned: true });
    const c = skill({ name: "gamma", updated: "2026-11-15", pinned: false });
    const links: Record<string, number> = { gamma: 4, alpha: 1, beta: 0 };

    expect(sortSkills([a, b, c], "pinned-az", (x) => links[x.name]).map((x) => x.name)).toEqual([
      "beta",
      "alpha",
      "gamma",
    ]);
    expect(sortSkills([a, b, c], "updated", (x) => links[x.name]).map((x) => x.name)).toEqual([
      "beta",
      "gamma",
      "alpha",
    ]);
    expect(sortSkills([a, b, c], "linked", (x) => links[x.name]).map((x) => x.name)).toEqual([
      "gamma",
      "alpha",
      "beta",
    ]);
    expect(sortSkills([a, b, c], "name-za", (x) => links[x.name]).map((x) => x.name)).toEqual([
      "gamma",
      "beta",
      "alpha",
    ]);
  });

  it("groups skills into Pinned, Synthesized from Memory, and domain categories", () => {
    const groups = groupSkillsByCategory([
      skill({ name: "ui-one", category: "UI & Design", pinned: true }),
      skill({ name: "crafted", category: "General", synthesized: true, revision: 3 }),
      skill({ name: "sec-one", category: "Security & Compliance" }),
      skill({ name: "sec-two", category: "Security & Compliance" }),
    ]);
    expect(groups.map((g) => g.category)).toEqual(["Pinned", "Synthesized", "Security & Compliance", "UI & Design"]);
    expect(groups[0].items.map((x) => x.name)).toEqual(["ui-one"]);
    expect(groups[1].items.map((x) => x.name)).toEqual(["crafted"]);
  });

  it("prioritizes synthesized skills in pinned-az, sorts by revisions, and computes growth stats", () => {
    const ext = skill({ name: "aaa-external", synthesized: false, revision: 1 });
    const synth1 = skill({ name: "mmm-synth", synthesized: true, revision: 1, updated: "2026-11-28" });
    const synth3 = skill({ name: "zzz-evolved", synthesized: true, revision: 3, updated: "2026-11-29" });
    const links: Record<string, number> = { "mmm-synth": 2, "zzz-evolved": 4, "aaa-external": 1 };

    expect(sortSkills([ext, synth1, synth3], "pinned-az", (x) => links[x.name]).map((x) => x.name)).toEqual([
      "mmm-synth",
      "zzz-evolved",
      "aaa-external",
    ]);
    expect(sortSkills([ext, synth1, synth3], "revisions", (x) => links[x.name]).map((x) => x.name)).toEqual([
      "zzz-evolved",
      "mmm-synth",
      "aaa-external",
    ]);
    expect(synthesizedGrowthStats([ext, synth1, synth3], (x) => links[x.name])).toEqual({
      total: 2,
      totalRevisions: 4,
      evolvedCount: 1,
      linkedMemories: 6,
    });
  });

  it("searches across name, description, category, tags, and body", () => {
    const item = skill({
      name: "pwa-offline",
      description: "Offline shell",
      category: "UI & Design",
      tags: ["mobile"],
      body: "Service worker cache",
    });
    for (const q of ["pwa", "design", "mobile", "service worker", "  "]) {
      expect(matchesSkillQuery(item, q)).toBe(true);
    }
    expect(matchesSkillQuery(item, "kubernetes")).toBe(false);
  });
});

describe("multi-word search and kind helpers", () => {
  it("matches each word separately, with loose endings for long words", () => {
    const item = skill({ name: "senior-data-scientist", description: "Statistical modeling and predictive analytics" });
    expect(matchesSkillQuery(item, "data analytics")).toBe(true);
    expect(matchesSkillQuery(item, "data statistics")).toBe(true);
    expect(matchesSkillQuery(item, "data kubernetes")).toBe(false);
  });

  it("labels and MCP calls cover commands", () => {
    expect(kindLabel("commands")).toBe("Command");
    expect(kindSingular("agents")).toBe("agent");
    expect(mcpCallFor({ kind: "commands", name: "a11y-audit" })).toBe('get_command("a11y-audit")');
    expect(mcpCallFor({ kind: "skills", name: "pdf" })).toBe('get_skill("pdf")');
  });
});
