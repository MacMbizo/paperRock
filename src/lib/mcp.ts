export interface McpCommands {
  readOnly: string;
  readWrite: string;
  /** JSON for tools that take an `mcpServers` config block */
  json: string;
}

const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;

/** Ready-to-paste setup for connecting an agent (e.g. Claude Code) to the workspace over MCP. */
export function mcpCommands(exe: string, workspace: string): McpCommands {
  return {
    readOnly: `claude mcp add paperrock -- ${q(exe)} ${q(workspace)}`,
    readWrite: `claude mcp add paperrock -- ${q(exe)} ${q(workspace)} --allow-write`,
    json: JSON.stringify({ mcpServers: { paperrock: { command: exe, args: [workspace] } } }, null, 2),
  };
}

/** Setup for connecting an agent to the memory vault (works with or without a workspace). */
export function memoryCommands(exe: string, vault: string, local = false): { add: string; json: string; briefing: string } {
  const args = local ? ["--vault", vault, "--trust", "local"] : ["--vault", vault];
  const shellArgs = `--vault ${q(vault)}${local ? " --trust local" : ""}`;
  return {
    add: `claude mcp add paperrock-memory -s user -- ${q(exe)} ${shellArgs}`,
    json: JSON.stringify({ mcpServers: { "paperrock-memory": { command: exe, args } } }, null, 2),
    briefing: `${q(exe)} ${shellArgs} --briefing`,
  };
}
