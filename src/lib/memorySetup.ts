import type { ClaudeSetupStatus, McpRegistration } from "./ipc";

export type StepState = "done" | "todo" | "attention" | "blocked";
export type StepId = "vault" | "connect" | "autoload";

export interface Step {
  id: StepId;
  title: string;
  detail: string;
  state: StepState;
}

export interface SetupInput {
  vaultReady: boolean;
  /** the MCP server exe was found next to the app */
  serverFound: boolean;
  mcp: McpRegistration | null;
  claude: Pick<ClaudeSetupStatus, "hook" | "claude_md"> | null;
}

/** What is done, what is next, and what needs a second look, for the Agent memory setup checklist. */
export function setupSteps(i: SetupInput): Step[] {
  const vault: Step = i.vaultReady
    ? { id: "vault", title: "Memory vault", detail: "Your private folder of memories is set up.", state: "done" }
    : { id: "vault", title: "Create your memory vault", detail: "A private folder where agents keep what they learn about you.", state: "todo" };

  let connect: Step;
  if (!i.vaultReady) connect = { id: "connect", title: "Connect Claude Code", detail: "Available once the vault exists.", state: "blocked" };
  else if (!i.serverFound) connect = { id: "connect", title: "Connect Claude Code", detail: "The paperRock MCP server was not found next to the app, so it cannot be connected from here.", state: "attention" };
  else if (i.mcp === "current") connect = { id: "connect", title: "Claude Code is connected", detail: "The memory server is registered and points at this vault.", state: "done" };
  else if (i.mcp === "stale") connect = { id: "connect", title: "Reconnect Claude Code", detail: "It is registered, but for a different copy of paperRock or a different vault.", state: "attention" };
  else if (i.mcp === "unknown") connect = { id: "connect", title: "Connect Claude Code", detail: "Could not read Claude Code's settings to check. Run the command below if you have not yet.", state: "todo" };
  else connect = { id: "connect", title: "Connect Claude Code", detail: "Register the memory server so Claude can read and save memories.", state: "todo" };

  let autoload: Step;
  const c = i.claude;
  if (!i.vaultReady) autoload = { id: "autoload", title: "Load memory automatically", detail: "Available once the vault exists.", state: "blocked" };
  else if (!c || c.hook === "error") autoload = { id: "autoload", title: "Load memory automatically", detail: "Claude Code's settings.json could not be read. Fix it first; nothing was changed.", state: "attention" };
  else if (c.hook === "current" && c.claude_md) autoload = { id: "autoload", title: "Memory loads automatically", detail: "Claude starts every session with your briefing.", state: "done" };
  else if (c.hook === "outdated") autoload = { id: "autoload", title: "Update automatic loading", detail: "The session-start hook points at a different copy of paperRock.", state: "attention" };
  else if (c.hook === "current" || c.claude_md) autoload = { id: "autoload", title: "Finish automatic loading", detail: c.hook === "current" ? "The hook is on, but the CLAUDE.md instructions are missing." : "The CLAUDE.md instructions are on, but the session-start hook is missing.", state: "attention" };
  else autoload = { id: "autoload", title: "Load memory automatically", detail: "Claude begins every session with your briefing, without being asked.", state: "todo" };

  return [vault, connect, autoload];
}

/** The first step that still needs the user, or null when everything is in place. */
export function nextStep(steps: Step[]): Step | null {
  return steps.find((s) => s.state === "todo" || s.state === "attention") ?? null;
}

export function setupProgress(steps: Step[]): { done: number; total: number; complete: boolean } {
  const done = steps.filter((s) => s.state === "done").length;
  return { done, total: steps.length, complete: done === steps.length };
}

/** Short status for the settings navigation. */
export function setupBadge(steps: Step[]): "ok" | "todo" | "attention" {
  if (steps.some((s) => s.state === "attention")) return "attention";
  return steps.every((s) => s.state === "done") ? "ok" : "todo";
}
