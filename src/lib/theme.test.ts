// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME, applyTheme, loadTheme, nextMode, nextStyle, parseTheme, saveTheme } from "./theme";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("theme", () => {
  it("falls back to defaults for missing or invalid data and migrates legacy themes", () => {
    expect(parseTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseTheme({ mode: "neon", accent: 5, style: "unknown" })).toEqual(DEFAULT_THEME);
    expect(parseTheme({ mode: "dark", accent: "rose" })).toEqual({ style: "obsidian", mode: "dark", accent: "rose" });
    expect(parseTheme({ style: "obsidian", mode: "dark", accent: "auto" })).toEqual({ style: "obsidian", mode: "dark", accent: "auto" });
    expect(parseTheme({ style: "editorial", mode: "system", accent: "auto" })).toEqual({ style: "editorial", mode: "system", accent: "auto" });
    expect(parseTheme({ style: "graphite", mode: "dark", accent: "auto" })).toEqual({ style: "graphite", mode: "dark", accent: "auto" });
    expect(parseTheme({ style: "neural", mode: "dark", accent: "auto" })).toEqual({ style: "neural", mode: "dark", accent: "auto" });
    expect(parseTheme({ style: "phosphor", mode: "light", accent: "auto" })).toEqual({ style: "phosphor", mode: "light", accent: "auto" });
    expect(loadTheme()).toEqual(DEFAULT_THEME);
  });

  it("round-trips through storage, and survives corrupt storage", () => {
    saveTheme({ style: "swiss", mode: "light", accent: "green" });
    expect(loadTheme()).toEqual({ style: "swiss", mode: "light", accent: "green" });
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
    applyTheme({ style: "obsidian", mode: "dark", accent: "auto" }, root);
    expect(root.dataset.style).toBe("obsidian");
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.accent).toBeUndefined();
    applyTheme({ style: "graphite", mode: "dark", accent: "violet" }, root);
    expect(root.dataset.style).toBe("graphite");
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.accent).toBe("violet");
    applyTheme({ style: "phosphor", mode: "dark", accent: "auto" }, root);
    expect(root.dataset.style).toBe("phosphor");
    expect(root.dataset.accent).toBeUndefined();
    applyTheme({ style: "editorial", mode: "system", accent: "auto" }, root);
    expect(root.dataset.style).toBeUndefined();
    expect(root.dataset.theme).toBeUndefined();
    expect(root.dataset.accent).toBeUndefined();
  });

  it("cycles modes and visual styles", () => {
    expect(nextMode("system")).toBe("light");
    expect(nextMode("light")).toBe("dark");
    expect(nextMode("dark")).toBe("system");

    expect(nextStyle("obsidian")).toBe("editorial");
    expect(nextStyle("editorial")).toBe("swiss");
    expect(nextStyle("swiss")).toBe("graphite");
    expect(nextStyle("graphite")).toBe("neural");
    expect(nextStyle("neural")).toBe("phosphor");
    expect(nextStyle("phosphor")).toBe("obsidian");
  });
});
