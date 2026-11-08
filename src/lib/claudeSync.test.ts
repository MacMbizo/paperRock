import { describe, expect, it } from "vitest";
import { buildExport, planSync, type SyncNote } from "./claudeSync";

const agent = (over: Record<string, unknown> = {}, body = "You review code.\n"): SyncNote => ({
  path: "agents/reviewer.md",
  data: { name: "code-reviewer", description: "Reviews code: carefully", tools: ["Read", "Grep"], model: "sonnet", ...over },
  body,
});

describe("buildExport", () => {
  it("writes an agent with frontmatter and the note body as the prompt", () => {
    const b = buildExport("agents", agent());
    expect(b.problems).toEqual([]);
    expect(b.name).toBe("code-reviewer");
    expect(b.content).toBe(
      '---\nname: code-reviewer\ndescription: "Reviews code: carefully"\ntools: Read, Grep\nmodel: sonnet\n---\n\nYou review code.\n',
    );
  });

  it("omits tools when empty and model when inherit", () => {
    const b = buildExport("agents", agent({ tools: [], model: "inherit" }));
    expect(b.content).not.toMatch(/tools:|model:/);
  });

  it("writes a skill with only name and description", () => {
    const b = buildExport("skills", agent({ tools: ["x"], model: "opus" }, "# Skill\n"));
    expect(b.content).toBe('---\nname: code-reviewer\ndescription: "Reviews code: carefully"\n---\n\n# Skill\n');
  });

  it("does not fold long descriptions", () => {
    const long = "word ".repeat(60).trim();
    expect(buildExport("skills", agent({ description: long })).content).toContain(`description: ${long}\n`);
  });

  it("reports problems instead of exporting bad data", () => {
    expect(buildExport("agents", agent({ name: "Bad Name" })).problems[0]).toMatch(/lowercase/);
    expect(buildExport("agents", agent({ name: "" })).problems).toContain("missing name");
    expect(buildExport("agents", agent({ description: " " })).problems).toContain("missing description");
    expect(buildExport("skills", agent({ description: "x".repeat(1025) })).problems[0]).toMatch(/1024/);
    expect(buildExport("agents", agent({ name: "../evil" })).problems.length).toBeGreaterThan(0);
  });
});

describe("planSync", () => {
  const n = agent();
  const exported = buildExport("agents", n).content;

  it("marks absent files as new and ticks them", () => {
    const [p] = planSync("agents", [n], {});
    expect(p).toMatchObject({ status: "new", selected: true });
  });

  it("recognises up-to-date files", () => {
    expect(planSync("agents", [n], { "code-reviewer": { content: exported, managed: true } })[0]).toMatchObject({ status: "unchanged", selected: false });
  });

  it("updates files we wrote, but leaves files edited elsewhere unticked", () => {
    expect(planSync("agents", [n], { "code-reviewer": { content: "old", managed: true } })[0]).toMatchObject({ status: "update", selected: true });
    expect(planSync("agents", [n], { "code-reviewer": { content: "hand edited", managed: false } })[0]).toMatchObject({ status: "modified-outside", selected: false });
  });

  it("blocks invalid notes and duplicate names", () => {
    const dup = { ...agent(), path: "agents/other.md" };
    const plan = planSync("agents", [n, dup, agent({ name: "" })], {});
    expect(plan.map((p) => p.status)).toEqual(["invalid", "invalid", "invalid"]);
    expect(plan[0].built.problems[0]).toMatch(/also exports/);
  });
});
