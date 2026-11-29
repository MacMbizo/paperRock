import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as ipc from "./ipc";
import { setupSteps, type Step } from "./memorySetup";

export interface MemorySetup {
  info: ipc.MemoryInfo | null;
  /** [path, found] of the bundled MCP server */
  exe: [string, boolean] | null;
  mcp: ipc.McpRegistration | null;
  claude: ipc.ClaudeSetupStatus | null;
  steps: Step[];
  /** the "include local-only notes" choice for the session-start hook */
  includeLocal: boolean;
  setIncludeLocal: (v: boolean) => void;
  /** whether to also install real-time UserPromptSubmit + PreToolUse nudge hooks */
  includeNudges: boolean;
  setIncludeNudges: (v: boolean) => void;
  refresh: () => Promise<void>;
  error: string;
}

/** Everything the Agent memory settings need in one place: vault, server, Claude Code registration and hook state. */
export function useMemorySetup(): MemorySetup {
  const [info, setInfo] = useState<ipc.MemoryInfo | null>(null);
  const [exe, setExe] = useState<[string, boolean] | null>(null);
  const [mcp, setMcp] = useState<ipc.McpRegistration | null>(null);
  const [claude, setClaude] = useState<ipc.ClaudeSetupStatus | null>(null);
  const [includeLocal, setIncludeLocal] = useState(false);
  const [includeNudges, setIncludeNudges] = useState(false);
  const [error, setError] = useState("");
  const nudgesSynced = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const i = await ipc.memoryInfo();
      setInfo(i);
      setError("");
      setExe(await ipc.mcpInfo().catch(() => null));
      if (i.status.exists) {
        setMcp(await ipc.claudeMcpStatus().catch(() => "unknown" as const));
        const st = await ipc.claudeSetupStatus(includeLocal).catch(() => null);
        setClaude(st);
        if (!nudgesSynced.current && st) {
          nudgesSynced.current = true;
          if (st.prompt_hook !== "none" || st.tool_hook !== "none") setIncludeNudges(true);
        }
      } else {
        setMcp(null);
        setClaude(null);
      }
    } catch (e) {
      setError(String(e));
    }
  }, [includeLocal]);

  useEffect(() => {
    // initial fetch from the backend (and again if the local-notes choice changes)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const steps = useMemo(
    () => setupSteps({ vaultReady: !!info?.status.exists, serverFound: !!exe?.[1], mcp, claude }),
    [info, exe, mcp, claude],
  );

  return { info, exe, mcp, claude, steps, includeLocal, setIncludeLocal, includeNudges, setIncludeNudges, refresh, error };
}
