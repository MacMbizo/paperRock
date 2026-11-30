import { describe, expect, it } from "vitest";
import { welcomeDecision } from "./welcome";

describe("welcomeDecision", () => {
  it("never shows again once seen", () => {
    expect(welcomeDecision(true, false)).toBe("skip");
    expect(welcomeDecision(true, null)).toBe("skip");
  });
  it("waits until the setup state is known", () => {
    expect(welcomeDecision(false, null)).toBe("wait");
  });
  it("shows on a first run with memory not set up", () => {
    expect(welcomeDecision(false, false)).toBe("show");
  });
  it("does not interrupt someone who already finished setup", () => {
    expect(welcomeDecision(false, true)).toBe("skip");
  });
});
