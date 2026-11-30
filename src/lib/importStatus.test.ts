import { describe, expect, it } from "vitest";
import { counts, inView, selectedByDefault, statusBadge, statusOf, type StatusLike } from "./importStatus";

const c = (status: string, extra: Partial<StatusLike> = {}): StatusLike => ({
  status,
  already_in_vault: status !== "new" && status !== "duplicate",
  changed_from_vault: false,
  safety_flags: [],
  ...extra,
});

describe("import status", () => {
  it("falls back to the old booleans", () => {
    expect(statusOf({ already_in_vault: false, changed_from_vault: false, safety_flags: [] })).toBe("new");
    expect(statusOf({ already_in_vault: true, changed_from_vault: true, safety_flags: [] })).toBe("changed");
    expect(statusOf({ already_in_vault: true, changed_from_vault: false, safety_flags: [] })).toBe("up-to-date");
  });

  it("a rescan highlights only new entries and changes, not what is already imported", () => {
    const items = ["new", "update", "conflict", "clash", "up-to-date", "up-to-date", "edited", "duplicate"].map((s) => c(s));
    const n = counts(items);
    expect(n.attention).toBe(4);
    expect(n.known).toBe(3);
    expect(n.duplicates).toBe(1);
    expect(n.all).toBe(8);
    expect(inView(c("up-to-date"), "attention")).toBe(false);
    expect(inView(c("duplicate"), "attention")).toBe(false);
  });

  it("ticks only clean new entries and safe updates by default", () => {
    expect(selectedByDefault(c("new"))).toBe(true);
    expect(selectedByDefault(c("update"))).toBe(true);
    expect(selectedByDefault(c("new", { safety_flags: ["network call"] }))).toBe(false);
    for (const s of ["conflict", "changed", "clash", "edited", "up-to-date", "duplicate"]) expect(selectedByDefault(c(s))).toBe(false);
  });

  it("explains clashes and duplicates", () => {
    expect(statusBadge(c("clash", { existing_source: "https://github.com/a/b" }), () => "a/b").label).toBe("Name taken (a/b)");
    expect(statusBadge(c("clash")).label).toBe("Name taken by your own");
    expect(statusBadge(c("duplicate", { duplicate_of: "pdf" })).label).toBe("Same as pdf");
  });
});
