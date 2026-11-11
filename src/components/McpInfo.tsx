import { useEffect, useState } from "react";
import * as ipc from "../lib/ipc";
import { mcpCommands } from "../lib/mcp";
import { useStore } from "../store";

const dim = { color: "var(--fg-dim)" } as const;

/** How to let an agent search and read (optionally write) the open workspace via the bundled MCP server. */
export function McpInfo() {
  const workspace = useStore((s) => s.workspace);
  const [info, setInfo] = useState<[string, boolean] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    ipc.mcpInfo().then(setInfo).catch(() => setInfo(null));
  }, []);

  if (!info) return null;
  if (!workspace) return <><h3 className="font-semibold mb-1">Connect your notes to agents</h3><p className="text-xs" style={dim}>Open a folder first to get the agent connection command.</p></>;
  if (!info[1]) return <><h3 className="font-semibold mb-1">Connect your notes to agents</h3><p className="text-xs" style={dim}>The MCP server (paperrock-mcp) was not found next to the app: {info[0]}</p></>;

  const cmds = mcpCommands(info[0], workspace);
  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied(null);
    }
  };
  const row = (label: string, text: string, note: string) => (
    <div className="mb-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium">{label}</span>
        <span style={dim}>{note}</span>
        <button className="ml-auto underline" onClick={() => copy(label, text)}>{copied === label ? "copied" : "copy"}</button>
      </div>
      <pre className="text-xs overflow-x-auto rounded p-2" style={{ background: "var(--bg-side)", border: "1px solid var(--border)" }}>{text}</pre>
    </div>
  );

  return (
    <div>
      <h3 className="font-semibold mb-1">Connect your notes to agents</h3>
      <p className="text-xs mb-2" style={dim}>
        Lets Claude Code or any MCP client use the agents and skills in your Agents/Skills collections on demand (list_library, get_skill, get_agent, plus MCP prompts and resources), and search and read your notes. Edit a skill here and every connected tool sees the change immediately. Run the command in a terminal.
      </p>
      {row("Read-only", cmds.readOnly, "recommended")}
      {row("Read + write", cmds.readWrite, "agent may create/overwrite notes")}
      {row("JSON config", cmds.json, "for other MCP clients")}
    </div>
  );
}
