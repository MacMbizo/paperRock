import { describe, expect, it } from "vitest";
import { mcpCommands } from "./mcp";

describe("mcpCommands", () => {
  const exe = String.raw`C:\App\paperrock-mcp.exe`;
  const ws = String.raw`C:\My Notes`;
  const c = mcpCommands(exe, ws);

  it("quotes paths with spaces and keeps write opt-in", () => {
    expect(c.readOnly).toBe(`claude mcp add paperrock -- "${exe}" "${ws}"`);
    expect(c.readOnly).not.toContain("--allow-write");
    expect(c.readWrite.endsWith("--allow-write")).toBe(true);
  });

  it("escapes embedded quotes", () => {
    expect(mcpCommands(exe, 'C:\\a"b').readOnly).toContain('"C:\\a\\"b"');
  });

  it("produces valid JSON config", () => {
    expect(JSON.parse(c.json).mcpServers.paperrock).toEqual({ command: exe, args: [ws] });
  });
});
