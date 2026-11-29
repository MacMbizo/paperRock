import { describe, expect, it } from "vitest";
import { dailyNotePath, dailyNoteTemplate, localIsoDate } from "./daily";

describe("daily notes", () => {
  it("formats local YYYY-MM-DD paths and frontmatter templates", () => {
    const sample = new Date(2026, 10, 9, 23, 30, 0);
    expect(localIsoDate(sample)).toBe("2026-11-09");
    expect(dailyNotePath(sample)).toBe("Daily/2026-11-09.md");
    const tpl = dailyNoteTemplate(sample);
    expect(tpl).toContain("date: 2026-11-09");
    expect(tpl).toContain("# 2026-11-09");
    expect(tpl).toContain("- [ ] ");
  });
});
