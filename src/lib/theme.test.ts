// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME, applyTheme, loadTheme, nextMode, parseTheme, saveTheme } from "./theme";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("theme", () => {
  it("falls back to defaults for missing or invalid data", () => {
    expect(parseTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseTheme({ mode: "neon", accent: 5 })).toEqual(DEFAULT_THEME);
    expect(parseTheme({ mode: "dark", accent: "rose" })).toEqual({ mode: "dark", accent: "rose" });
    expect(loadTheme()).toEqual(DEFAULT_THEME);
  });

  it("round-trips through storage, and survives corrupt storage", () => {
    saveTheme({ mode: "light", accent: "green" });
    expect(loadTheme()).toEqual({ mode: "light", accent: "green" });
    localStorage.setItem("paperrock.theme", "{not json");
    expect(loadTheme()).toEqual(DEFAULT_THEME);
  });

  it("does not throw when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadTheme()).toEqual(DEFAULT_THEME);
    expect(() => saveTheme(DEFAULT_THEME)).not.toThrow();
  });

  it("sets and clears data attributes on the root", () => {
    const root = document.createElement("div");
    applyTheme({ mode: "dark", accent: "violet" }, root);
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.accent).toBe("violet");
    applyTheme({ mode: "system", accent: "blue" }, root);
    expect(root.dataset.theme).toBeUndefined();
    expect(root.dataset.accent).toBeUndefined();
  });

  it("cycles modes", () => {
    expect(nextMode("system")).toBe("light");
    expect(nextMode("light")).toBe("dark");
    expect(nextMode("dark")).toBe("system");
  });
});
