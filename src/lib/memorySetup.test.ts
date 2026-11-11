import { describe, expect, it } from "vitest";
import { nextStep, setupBadge, setupProgress, setupSteps, type SetupInput } from "./memorySetup";

const ready: SetupInput = { vaultReady: true, serverFound: true, mcp: "current", claude: { hook: "current", claude_md: true } };
const state = (i: Partial<SetupInput>) => setupSteps({ ...ready, ...i }).map((s) => s.state);

describe("memory setup checklist", () => {
  it("starts with only the vault to do, and blocks the rest until it exists", () => {
    const steps = setupSteps({ vaultReady: false, serverFound: true, mcp: null, claude: null });
    expect(steps.map((s) => s.state)).toEqual(["todo", "blocked", "blocked"]);
    expect(nextStep(steps)?.id).toBe("vault");
  });

  it("is complete when the vault, connection and auto-load are all in place", () => {
    const steps = setupSteps(ready);
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "done"]);
    expect(nextStep(steps)).toBeNull();
    expect(setupProgress(steps)).toEqual({ done: 3, total: 3, complete: true });
    expect(setupBadge(steps)).toBe("ok");
  });

  it("walks the user to the first unfinished step", () => {
    const s = setupSteps({ ...ready, mcp: "none", claude: { hook: "none", claude_md: false } });
    expect(s.map((x) => x.state)).toEqual(["done", "todo", "todo"]);
    expect(nextStep(s)?.id).toBe("connect");
    expect(setupProgress(s)).toMatchObject({ done: 1, complete: false });
    expect(setupBadge(s)).toBe("todo");
  });

  it("flags a registration that points at a different copy or vault", () => {
    expect(state({ mcp: "stale" })[1]).toBe("attention");
    expect(setupBadge(setupSteps({ ...ready, mcp: "stale" }))).toBe("attention");
  });

  it("treats an unreadable Claude config as something to do, not as broken", () => {
    const s = setupSteps({ ...ready, mcp: "unknown" })[1];
    expect(s.state).toBe("todo");
    expect(s.detail).toContain("Could not read");
  });

  it("reports a missing server binary instead of offering a command that cannot work", () => {
    expect(state({ serverFound: false, mcp: "none" })[1]).toBe("attention");
  });

  it("distinguishes a stale hook, a half-finished install and an unreadable settings file", () => {
    expect(state({ claude: { hook: "outdated", claude_md: true } })[2]).toBe("attention");
    expect(state({ claude: { hook: "current", claude_md: false } })[2]).toBe("attention");
    expect(state({ claude: { hook: "none", claude_md: true } })[2]).toBe("attention");
    expect(state({ claude: { hook: "error", claude_md: false } })[2]).toBe("attention");
    expect(state({ claude: null })[2]).toBe("attention");
    expect(setupSteps({ ...ready, claude: { hook: "current", claude_md: false } })[2].detail).toContain("CLAUDE.md");
  });

  it("prefers the earliest problem when several steps need attention", () => {
    const s = setupSteps({ ...ready, mcp: "stale", claude: { hook: "outdated", claude_md: true } });
    expect(nextStep(s)?.id).toBe("connect");
  });
});
