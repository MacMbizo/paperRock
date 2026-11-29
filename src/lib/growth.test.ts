import { describe, expect, it } from "vitest";
import type { Memory } from "./ipc";
import { problems, TEMPLATES } from "./schema";
import { newMemoryProblem } from "./memory";
import {
  buildGrowthReport,
  defaultCueForGrowth,
  draftMemoryFromGrowth,
  draftWorkspaceArtifact,
  growthKind,
  growthStatus,
  isFocusDue,
  nudgeBadge,
  parseArtifactLink,
  parseGlobs,
  parseGrowthBody,
  partitionGrowthEntries,
  resolveEvidence,
  skillSlug,
} from "./growth";

const mem = (over: Partial<Memory>): Memory => ({
  slug: "entry",
  name: "Testing habits",
  description: "Run checks before wrapping up",
  mtype: "growth",
  scope: "global",
  surface: "digest",
  share: "local-only",
  confidence: "medium",
  source: "observed",
  origin: "analysis",
  created: "2026-11-01",
  last_confirmed: "2026-11-10",
  expires: "",
  tags: ["watch-out"],
  updates: "",
  trigger: "",
  status: "",
  review_on: "",
  linked: [],
  nudge: "",
  cue: "",
  file_globs: [],
  body: "**Observed:** Tests were sometimes skipped on small edits.\n\n**Evidence:** Run tsc first; Skipped tests\n\n**Trend:** recurring\n\n**Try:** Run `npm test` before finishing.",
  ...over,
});

describe("growth helpers", () => {
  it("parses structured growth bodies with and without watch-for or extra prose", () => {
    const p = parseGrowthBody(mem({}).body);
    expect(p.observed).toBe("Tests were sometimes skipped on small edits.");
    expect(p.evidence).toEqual(["Run tsc first", "Skipped tests"]);
    expect(p.trend).toBe("recurring");
    expect(p.practice).toBe("Run `npm test` before finishing.");
    expect(p.watchFor).toBe("");

    const strength = parseGrowthBody(
      "**Observed:** Calm minimal UI.\n\n**Evidence:** Prefers whitespace; Contrast check\n\n**Trend:** new\n\n**Watch for overdoing it:** Avoid polishing prototypes too early.\n\nPersonal note.",
    );
    expect(strength.watchFor).toBe("Avoid polishing prototypes too early.");
    expect(strength.extra).toBe("Personal note.");
  });

  it("matches evidence citations to saved memories case-insensitively by name or slug", () => {
    const saved = [
      mem({ slug: "run-tsc-first", name: "Run tsc first", mtype: "lesson" }),
      mem({ slug: "contrast-check", name: "Contrast check", mtype: "preference" }),
    ];
    const refs = resolveEvidence(["run tsc first", "contrast-check", "Missing note"], saved);
    expect(refs[0].memory?.slug).toBe("run-tsc-first");
    expect(refs[1].memory?.slug).toBe("contrast-check");
    expect(refs[2].memory).toBeNull();
  });

  it("identifies kind, status, focus due state, and partitions entries", () => {
    const dueFocus = mem({ slug: "f1", name: "Focus due", status: "focus", review_on: "2026-11-10" });
    const laterFocus = mem({ slug: "f2", name: "Focus later", status: "focus", review_on: "2026-12-01" });
    const strength = mem({ slug: "s1", name: "UI taste", tags: ["strength"] });
    const guardrailed = mem({ slug: "g1", name: "Guardrailed", status: "guardrailed", tags: ["watch-out"] });
    const parked = mem({ slug: "p1", name: "Parked", status: "parked" });
    const grad = mem({ slug: "w1", name: "Won", status: "graduated", last_confirmed: "2026-11-15" });

    expect(growthKind(strength)).toBe("strength");
    expect(growthKind(mem({ tags: [] }))).toBe("growth");
    expect(growthStatus(mem({ status: "weird" }))).toBe("active");
    expect(isFocusDue(dueFocus, "2026-11-19")).toBe(true);
    expect(isFocusDue(laterFocus, "2026-11-19")).toBe(false);

    const parts = partitionGrowthEntries([laterFocus, dueFocus, strength, guardrailed, parked, grad], "2026-11-19");
    expect(parts.focus.map((m) => m.slug)).toEqual(["f1", "f2"]);
    expect(parts.activeGroups.map((g) => g.label)).toEqual(["Strengths", "Watch-outs"]);
    expect(parts.parked.map((m) => m.slug)).toEqual(["p1"]);
    expect(parts.graduated.map((m) => m.slug)).toEqual(["w1"]);
  });

  it("parses memory and workspace note artifact links", () => {
    expect(parseArtifactLink("memory:testing-habits-guardrail")).toEqual({
      kind: "memory",
      target: "testing-habits-guardrail",
      label: "testing-habits-guardrail",
    });
    expect(parseArtifactLink("note:Skills/testing-habits.md")).toEqual({
      kind: "note",
      target: "Skills/testing-habits.md",
      label: "testing-habits.md",
    });
  });

  it("creates neutral shareable drafts in all promote modes without leaking diagnosis prose", () => {
    const src = mem({
      name: "A".repeat(90),
      body: "**Observed:** Observed private details.\n\n**Evidence:** Secret one; Secret two\n\n**Trend:** recurring\n\n**Try:** Run `npm test` before finishing.\n\n**Watch for overdoing it:** Do not block tiny experiments.",
    });

    for (const mode of ["guardrail", "coach", "standard"] as const) {
      const d = draftMemoryFromGrowth(src, mode);
      expect(d.share).toBe("any");
      expect(d.name.length).toBeLessThanOrEqual(80);
      expect(d.description.length).toBeLessThanOrEqual(300);
      expect(newMemoryProblem(d)).toBeNull();
      expect(d.body).not.toContain("**Observed:**");
      expect(d.body).not.toContain("**Evidence:**");
      expect(d.body).not.toContain("Secret one");
    }

    expect(draftMemoryFromGrowth(mem({}), "guardrail")).toMatchObject({ type: "lesson", tags: ["guardrail", "from-growth"] });
    expect(draftMemoryFromGrowth(mem({}), "coach")).toMatchObject({ type: "feedback", tags: ["coach", "from-growth"] });
    expect(draftMemoryFromGrowth(mem({ tags: ["strength"] }), "standard")).toMatchObject({ type: "preference", tags: ["standard", "from-growth"] });
  });

  it("drafts valid Skills and Agents workspace artifacts matching collection schemas", () => {
    expect(skillSlug("  UI & UX Polish!!  ")).toBe("ui-ux-polish");
    expect(skillSlug("***")).toBe("growth-skill");
    expect(skillSlug("a".repeat(100)).length).toBeLessThanOrEqual(64);

    const skillSchema = TEMPLATES.find((t) => t.key === "skills")!.schema;
    const agentSchema = TEMPLATES.find((t) => t.key === "agents")!.schema;

    const strength = mem({
      name: "Calm Minimal UI",
      tags: ["strength"],
      body: "**Observed:** Keeps layouts spacious and accessible.\n\n**Evidence:** A; B\n\n**Trend:** recurring\n\n**Watch for overdoing it:** Avoid delaying drafts for polish.",
    });

    const sk = draftWorkspaceArtifact(strength, "skills");
    expect(problems(skillSchema, sk.frontmatter)).toEqual({});
    expect(sk.markdown).toContain("## Balance");
    expect(sk.markdown).not.toContain("**Evidence:**");

    const ag = draftWorkspaceArtifact(strength, "agents");
    expect(problems(agentSchema, ag.frontmatter)).toEqual({});
    expect(ag.markdown).toContain("## What to watch out for");
  });

  it("builds a complete private growth reflection report", () => {
    const saved = [mem({ slug: "run-tsc-first", name: "Run tsc first", mtype: "lesson", created: "2026-10-05" })];
    const entries = [
      mem({ slug: "f1", name: "Focus area", status: "focus", review_on: "2026-12-01", linked: ["memory:rule-a"] }),
      mem({ slug: "s1", name: "UI taste", tags: ["strength"], body: "**Observed:** Clean layouts.\n\n**Evidence:** Run tsc first\n\n**Trend:** new\n\n**Watch for overdoing it:** Ship earlier." }),
      mem({ slug: "w1", name: "Won area", status: "graduated", last_confirmed: "2026-11-18" }),
      mem({ slug: "p1", name: "Parked area", status: "parked" }),
    ];
    const md = buildGrowthReport(entries, saved, "2026-11-19");
    expect(md).toContain("# Private Growth & Reflection Report");
    expect(md).toContain("## Active focus");
    expect(md).toContain("## Strengths");
    expect(md).toContain("**Watch for overdoing it:** Ship earlier.");
    expect(md).toContain("Run tsc first (2026-10-05)");
    expect(md).toContain("**Linked:** rule-a");
    expect(md).toContain("## Graduated wins");
    expect(md).toContain("## Parked");
  });

  it("parses globs, derives neutral cues, and formats nudge badges", () => {
    expect(parseGlobs(" *.tsx, *.css \n git-commit *.tsx ")).toEqual(["*.tsx", "*.css", "git-commit"]);
    const s = mem({ name: "UI Taste", body: "**Observed:** Spacious calm UI.\n\n**Watch for overdoing it:** Ship earlier." });
    expect(defaultCueForGrowth(s, "apply")).toBe("Spacious calm UI.");
    expect(defaultCueForGrowth(s, "coach")).toContain("check-in question");
    expect(defaultCueForGrowth(s, "whisper")).toContain("Ship earlier.");
    expect(defaultCueForGrowth(s, "")).toBe("");
    expect(nudgeBadge({ nudge: "", trigger: "x", file_globs: [] })).toBeNull();
    expect(nudgeBadge({ nudge: "whisper", trigger: "design, UI", file_globs: [] })).toBe("Whisper · design, UI");
    expect(nudgeBadge({ nudge: "apply", trigger: "", file_globs: ["*.tsx", "*.css"] })).toBe("Silent apply · *.tsx, *.css");
    expect(nudgeBadge({ nudge: "private", trigger: "", file_globs: [] })).toBe("Private band");
  });
});
