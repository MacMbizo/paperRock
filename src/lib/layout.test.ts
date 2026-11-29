// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SIDEBAR_WIDTH,
  DEFAULT_SPLIT_RATIO,
  clampSidebarWidth,
  clampSplitRatio,
  loadLayout,
  saveLayout,
} from "./layout";

afterEach(() => localStorage.clear());

describe("layout persistence and clamping", () => {
  it("clamps sidebar width and split ratio to usable bounds", () => {
    expect(clampSidebarWidth(100)).toBe(200);
    expect(clampSidebarWidth(600)).toBe(420);
    expect(clampSidebarWidth(NaN)).toBe(DEFAULT_SIDEBAR_WIDTH);

    expect(clampSplitRatio(0.1)).toBe(0.25);
    expect(clampSplitRatio(0.95)).toBe(0.7);
    expect(clampSplitRatio(Infinity)).toBe(DEFAULT_SPLIT_RATIO);
  });

  it("round-trips saved layout and survives corrupt storage", () => {
    expect(loadLayout()).toEqual({
      sidebarOpen: true,
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      splitRatio: DEFAULT_SPLIT_RATIO,
      notesEnabled: false,
    });

    saveLayout({ sidebarOpen: false, sidebarWidth: 320, splitRatio: 0.42, notesEnabled: true });
    expect(loadLayout()).toEqual({ sidebarOpen: false, sidebarWidth: 320, splitRatio: 0.42, notesEnabled: true });

    localStorage.setItem("paperrock.layout.v1", "{bad");
    expect(loadLayout()).toEqual({
      sidebarOpen: true,
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      splitRatio: DEFAULT_SPLIT_RATIO,
      notesEnabled: false,
    });
  });
});
