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
