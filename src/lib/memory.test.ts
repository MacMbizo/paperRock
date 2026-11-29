import { describe, expect, it } from "vitest";
import type { Memory, MemoryDigest, MemoryHealth } from "./ipc";
import { alwaysNotice, attentionCount, formatOrigin, groupByType, matchesQuery, parseTags, shareLabel, toEdit } from "./memory";

const mem = (over: Partial<Memory>): Memory => ({
  slug: "a", name: "A", description: "d", mtype: "preference", scope: "global", surface: "digest", share: "any", confidence: "medium",
  source: "observed", origin: "", created: "", last_confirmed: "", expires: "", tags: [], updates: "", body: "b", trigger: "", status: "", review_on: "", linked: [], nudge: "", cue: "", file_globs: [], ...over,
});
const digest = (over: Partial<MemoryDigest>): MemoryDigest => ({ inbox: 0, new: [], updated: [], always: [], stale: 0, digest_days: 7, due: false, last_review: 0, growth_due: false, last_analysis: 0, focus_due: 0, ...over });

describe("memory helpers", () => {
  it("groups by type in display order and drops empty groups", () => {
    const g = groupByType([mem({ slug: "x", mtype: "lesson" }), mem({ slug: "y", mtype: "preference" }), mem({ slug: "z", mtype: "preference" })]);
    expect(g.map((x) => x.type)).toEqual(["preference", "lesson"]);
    expect(g[0].items).toHaveLength(2);
    expect(g[0].label).toBe("Preferences");
  });

  it("searches name, description, tags and body", () => {
    const m = mem({ name: "Dark mode", description: "UI taste", tags: ["theme"], body: "Late night" });
    for (const q of ["dark", "TASTE", "theme", "late", "  "]) expect(matchesQuery(m, q)).toBe(true);
    expect(matchesQuery(m, "zebra")).toBe(false);
  });

  it("round-trips a memory into an edit request", () => {
    const e = toEdit(mem({ mtype: "lesson", tags: ["x"] }), true);
    expect(e).toMatchObject({ slug: "a", inbox: true, type: "lesson", tags: ["x"], share: "any" });
  });

  it("parses comma separated tags", () => {
    expect(parseTags(" a, b ,,c ")).toEqual(["a", "b", "c"]);
    expect(parseTags("")).toEqual([]);
  });

  it("counts proposals always, and changes only when a review is due", () => {
    expect(attentionCount(null)).toBe(0);
    expect(attentionCount(digest({ inbox: 2, new: [mem({})], due: false }))).toBe(2);
    expect(attentionCount(digest({ inbox: 2, new: [mem({})], updated: [mem({})], due: true }))).toBe(4);
    expect(attentionCount(digest({ growth_due: true }))).toBe(1);
    expect(attentionCount(digest({ growth_due: true, focus_due: 2 }))).toBe(3);
  });

  it("flags watch-out changes straight away", () => {
    expect(alwaysNotice(digest({}))).toBeNull();
    expect(alwaysNotice(null)).toBeNull();
    expect(alwaysNotice(digest({ always: ["A", "B"] }))).toContain("A, B");
    expect(alwaysNotice(digest({ always: ["A", "B", "C", "D", "E"] }))).toContain("and 2 more");
  });

  it("labels sharing and agent origins plainly", () => {
    expect(shareLabel("any")).toBe("shareable");
    expect(shareLabel("local-only")).toBe("local only");
    expect(shareLabel("never")).toBe("never shared");
    expect(formatOrigin("antigravity")).toBe("Antigravity");
    expect(formatOrigin("claude-code")).toBe("Claude Code");
    expect(formatOrigin("mcp")).toBe("MCP agent");
    expect(formatOrigin("custom-ide")).toBe("custom-ide");
    expect(formatOrigin("")).toBe("");
  });
});

import { healthIssueCount, healthSections, analysisDate, analysisMessage, blankMemory, growthGroups, defaultShare, needsSetup, newMemoryProblem, projectScope, setupSummary } from "./memory";

describe("Claude Code setup helpers", () => {
  it("summarises each state", () => {
    expect(setupSummary({ hook: "none", claude_md: false, error: null })).toContain("briefing: off");
    expect(setupSummary({ hook: "current", claude_md: true, error: null })).toContain("briefing: on");
    expect(setupSummary({ hook: "outdated", claude_md: true, error: null })).toContain("update it");
    expect(setupSummary({ hook: "error", claude_md: false, error: "bad json" })).toBe("bad json");
  });

  it("offers setup until both parts are current", () => {
    expect(needsSetup({ hook: "current", claude_md: true })).toBe(false);
    expect(needsSetup({ hook: "current", claude_md: false })).toBe(true);
    expect(needsSetup({ hook: "outdated", claude_md: true })).toBe(true);
    expect(needsSetup({ hook: "none", claude_md: false })).toBe(true);
  });
});

describe("new memory helpers", () => {
  it("builds project scopes and sensible defaults", () => {
    expect(projectScope("  paperRock ")).toBe("project:paperRock");
    expect(defaultShare("profile")).toBe("local-only");
    expect(defaultShare("growth")).toBe("local-only");
    expect(defaultShare("lesson")).toBe("any");
    expect(blankMemory("project:x", "lesson")).toMatchObject({ scope: "project:x", type: "lesson", share: "any", surface: "digest" });
  });

  it("explains what is missing", () => {
    const ok = { name: "A", description: "d", body: "b", scope: "global" };
    expect(newMemoryProblem(ok)).toBeNull();
    expect(newMemoryProblem({ ...ok, name: "!!" })).toContain("name");
    expect(newMemoryProblem({ ...ok, description: " " })).toContain("description");
    expect(newMemoryProblem({ ...ok, body: "" })).toContain("details");
    expect(newMemoryProblem({ ...ok, description: "x".repeat(301) })).toContain("300");
    expect(newMemoryProblem({ ...ok, scope: "project: " })).toContain("project");
  });

  it("carries a lesson trigger into an edit", () => {
    expect(toEdit(mem({ trigger: "when editing TypeScript" }), false).trigger).toBe("when editing TypeScript");
  });
});

describe("growth helpers", () => {
  it("groups growth entries by kind in a fixed order", () => {
    const g = growthGroups([mem({ slug: "a", tags: ["watch-out"] }), mem({ slug: "b", tags: ["strength"] }), mem({ slug: "c", tags: [] }), mem({ slug: "d", tags: ["growth"] })]);
    expect(g.map((x) => x.label)).toEqual(["Strengths", "Watch-outs", "Areas to grow"]);
    expect(g[2].items.map((m) => m.slug)).toEqual(["c", "d"]);
    expect(growthGroups([])).toEqual([]);
  });

  it("describes what an analysis did and where it ran", () => {
    expect(analysisMessage({ proposed: 2, failed: [], sent: 14, withheld: 0, local: true, returned: 2 })).toBe("14 notes analysed on this machine. 2 proposals waiting in your Inbox.");
    expect(analysisMessage({ proposed: 1, failed: ["X: bad"], sent: 1, withheld: 3, local: false, returned: 1 })).toContain("1 note analysed with your configured cloud provider; 3 kept out");
    expect(analysisMessage({ proposed: 1, failed: ["X: bad"], sent: 1, withheld: 0, local: true, returned: 1 })).toContain("1 could not be saved: X: bad");
    expect(analysisMessage({ proposed: 0, failed: [], sent: 8, withheld: 0, local: true, returned: 0 })).toContain("No clear patterns yet");
    expect(analysisMessage({ proposed: 0, failed: [], sent: 8, withheld: 0, local: true, returned: 6 })).toContain("suggested 6 patterns, but none was backed");
  });

  it("formats the last analysis date", () => {
    expect(analysisDate(0)).toBe("never");
    expect(analysisDate(1_700_000_000)).not.toBe("never");
  });
});

describe("health helpers", () => {
  const empty: MemoryHealth = { stale: [], expired: [], unused: [], overlaps: [], low_confidence: [], conflicts: [], total: 0 };

  it("returns nothing for a healthy vault", () => {
    expect(healthSections(empty)).toEqual([]);
    expect(healthIssueCount(empty)).toBe(0);
  });

  it("orders sections by urgency, skips empty ones, counts conflicts, and flattens duplicate pairs", () => {
    const a = mem({ slug: "a" });
    const b = mem({ slug: "b" });
    const h: MemoryHealth = {
      ...empty,
      unused: [a],
      stale: [b],
      overlaps: [[a, b]],
      conflicts: [{ a, b, reason: "opposing preferences" }],
    };
    const sections = healthSections(h);
    expect(sections.map((s) => s.key)).toEqual(["overlaps", "stale", "unused"]);
    expect(sections[0].items.map((m) => m.slug)).toEqual(["a", "b"]);
    expect(healthIssueCount(h)).toBe(4);
  });
});

import { domainSuggestions, joinScope, linkedMemoriesForNote, memoryTitle, projectNames, splitScope } from "./memory";

describe("scope helpers", () => {
  it("splits and joins scopes", () => {
    expect(splitScope("global")).toEqual({ kind: "global", name: "" });
    expect(splitScope("project: paperRock ")).toEqual({ kind: "project", name: "paperRock" });
    expect(splitScope("domain:typescript")).toEqual({ kind: "domain", name: "typescript" });
    expect(splitScope("weird")).toEqual({ kind: "global", name: "" });
    expect(joinScope("global", "x")).toBe("global");
    expect(joinScope("project", " pr ")).toBe("project:pr");
  });
  it("lists project names and picks a readable title", () => {
    const m = (scope: string) => ({ scope }) as never;
    expect(projectNames([m("project:b"), m("global"), m("project:a"), m("project:b")])).toEqual(["a", "b"]);
    expect(memoryTitle({ name: "dark-mode", description: " Prefers dark mode " })).toBe("Prefers dark mode");
    expect(memoryTitle({ name: "dark-mode", description: "" })).toBe("dark-mode");
  });

  it("finds memories linked to a specific workspace note and suggests domains", () => {
    const a = mem({ slug: "a", scope: "domain:Mobile", tags: ["PWA", "watch-out"], linked: ["note:Work/Spec.md", "memory:rule-1"] });
    const b = mem({ slug: "b", scope: "global", tags: ["Rust"], linked: ["note:Other.md"] });
    expect(linkedMemoriesForNote([a, b], "work/spec.md").map((m) => m.slug)).toEqual(["a"]);
    expect(domainSuggestions([a, b])).toEqual(["mobile", "pwa", "rust"]);
  });
});
