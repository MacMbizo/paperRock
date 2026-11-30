import { describe, expect, it } from "vitest";
import type { Commit, LibraryItem, Memory } from "./ipc";
import { agentContributionCounts, buildAgentTimeline, normalizeOrigin, parseCommitOrigin } from "./timeline";

const mem = (over: Partial<Memory>): Memory => ({
  slug: "s",
  name: "n",
  description: "d",
  mtype: "decision",
  scope: "global",
  surface: "digest",
  share: "any",
  confidence: "high",
  source: "user-stated",
  origin: "claude-code",
  created: "2026-11-28",
  last_confirmed: "2026-11-29",
  expires: "",
  tags: [],
  updates: "",
  trigger: "",
  status: "",
  review_on: "",
  linked: [],
  nudge: "",
  cue: "",
  file_globs: [],
  body: "b",
  ...over,
});

const lib = (over: Partial<LibraryItem>): LibraryItem => ({
  kind: "skills",
  name: "pwa-craft",
  description: "Offline shell",
  tools: [],
  model: "",
  body: "Body",
  path: "skills/synthesized/pwa-craft/SKILL.md",
  source: "vault",
  tags: [],
  updated: "2026-11-30",
  origin: "synthesized",
  source_repo: "",
  source_commit: "",
  category: "UI & Design",
  pinned: false,
  synthesized: true,
  created: "2026-11-30",
  revision: 2,
  argument_hint: "",
  ...over,
});

describe("cross-agent timeline helpers", () => {
  it("normalizes client origins and parses git commit attribution", () => {
    expect(normalizeOrigin("Claude")).toBe("claude-code");
    expect(normalizeOrigin("antigravity")).toBe("antigravity");
    expect(parseCommitOrigin("memory: save foo (via cursor)")).toBe("cursor");
    expect(parseCommitOrigin("library: import skills")).toBe("user");
  });

  it("counts contributions and filters timeline by origin in reverse chronological order", () => {
    const memories = [
      mem({ slug: "m1", description: "Decision one", origin: "claude", last_confirmed: "2026-11-28" }),
      mem({ slug: "m2", description: "Decision two", origin: "antigravity", last_confirmed: "2026-11-29" }),
    ];
    const skills = [lib({ name: "pwa-craft", updated: "2026-11-30" })];
    const commits: Commit[] = [
      { hash: "1111", short: "1111", date: "2026-11-29T18:00:00Z", message: "memory: save m2 (via antigravity)" },
    ];

    expect(agentContributionCounts(memories, skills)).toEqual([
      { origin: "antigravity", label: "Antigravity", count: 1 },
      { origin: "claude-code", label: "Claude Code", count: 1 },
      { origin: "synthesized", label: "Synthesized", count: 1 },
    ]);

    const all = buildAgentTimeline(memories, skills, commits);
    expect(all.map((e) => e.id)).toEqual(["lib:skills:pwa-craft", "git:1111", "mem:m2", "mem:m1"]);

    const antiOnly = buildAgentTimeline(memories, skills, commits, "antigravity");
    expect(antiOnly.map((e) => e.id)).toEqual(["git:1111", "mem:m2"]);
  });
});
