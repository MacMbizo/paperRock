import { describe, expect, it } from "vitest";
import { mcpCommands, memoryCommands } from "./mcp";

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

describe("memoryCommands", () => {
  const exe = String.raw`C:\App\paperrock-mcp.exe`;
  const vault = String.raw`C:\Users\me\paperRock-memory`;

  it("points the server at the vault and defaults to a cloud client", () => {
    const c = memoryCommands(exe, vault);
    expect(c.add).toBe(`claude mcp add paperrock-memory -s user -- "${exe}" --vault "${vault}"`);
    expect(c.add).not.toContain("--trust");
    expect(c.briefing.endsWith(" --briefing")).toBe(true);
    expect(JSON.parse(c.json).mcpServers["paperrock-memory"]).toEqual({ command: exe, args: ["--vault", vault] });
  });

  it("only marks a client local when asked", () => {
    expect(memoryCommands(exe, vault, true).add).toContain("--trust local");
  });
});
