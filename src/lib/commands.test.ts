import { describe, expect, it } from "vitest";
import { filterCommands, parsePaletteInput, type PaletteAction } from "./commands";

describe("parsePaletteInput", () => {
  it("switches modes on leading >, @, or ? prefixes", () => {
    expect(parsePaletteInput("> split view", "text")).toEqual({ mode: "commands", query: "split view" });
    expect(parsePaletteInput("@ design cue", "text")).toEqual({ mode: "memory", query: "design cue" });
    expect(parsePaletteInput("? auth flow", "commands")).toEqual({ mode: "meaning", query: "auth flow" });
  });

  it("keeps explicit mode when no prefix is present", () => {
    expect(parsePaletteInput("meeting notes", "memory")).toEqual({ mode: "memory", query: "meeting notes" });
    expect(parsePaletteInput("", "text")).toEqual({ mode: "text", query: "" });
  });
});

describe("filterCommands", () => {
  const noop = () => {};
  const list: PaletteAction[] = [
    { id: "new-note", section: "Notes", label: "Create new note", keywords: "file add", run: noop },
    { id: "growth", section: "Memory", label: "Open Growth & Nudges", keywords: "coach review", run: noop },
    { id: "split", section: "View", label: "Toggle split pane", keywords: "side by side", run: noop },
  ];

  it("matches multi-word queries across section, label, and keywords", () => {
    expect(filterCommands(list, "").map((a) => a.id)).toEqual(["new-note", "growth", "split"]);
    expect(filterCommands(list, "coach growth").map((a) => a.id)).toEqual(["growth"]);
    expect(filterCommands(list, "view side").map((a) => a.id)).toEqual(["split"]);
    expect(filterCommands(list, "nonexistent")).toEqual([]);
  });
});
