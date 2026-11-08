import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export interface TreeNode {
  name: string;
  path: string;
  is_dir: boolean;
  has_schema: boolean;
  children: TreeNode[];
}
export interface NoteFile {
  path: string;
  content: string;
}
export interface SearchHit {
  path: string;
  snippet: string;
}

export const pickFolder = async (): Promise<string | null> => {
  const r = await open({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
};

export const openWorkspace = (path: string) => invoke<TreeNode[]>("open_workspace", { path });
export const listTree = () => invoke<TreeNode[]>("list_tree");
export const readNote = (path: string) => invoke<string>("read_note", { path });
export const writeNote = (path: string, content: string) => invoke<void>("write_note", { path, content });
export const createNote = (path: string) => invoke<void>("create_note", { path });
export const createFolder = (path: string) => invoke<void>("create_folder", { path });
export const deleteEntry = (path: string) => invoke<void>("delete_entry", { path });
export const renameEntry = (from: string, to: string) => invoke<void>("rename_entry", { from, to });
export const searchNotes = (query: string) => invoke<SearchHit[]>("search", { query });
export const readFolderNotes = (dir: string) => invoke<NoteFile[]>("read_folder_notes", { dir });

export interface AiSettings {
  provider: "claude" | "openai" | "ollama";
  claude_model: string;
  ollama_url: string;
  ollama_model: string;
  openai_url: string;
  openai_model: string;
  embed_provider: "ollama" | "openai";
  embed_model: string;
}
export interface Proposal {
  summary: string;
  tags: string[];
  category: string;
}
export const getAiSettings = () => invoke<AiSettings>("get_ai_settings");
export const saveAiSettings = (settings: AiSettings) => invoke<void>("save_ai_settings", { settings });
export const hasApiKey = (settings: AiSettings) => invoke<boolean>("has_api_key", { settings });
export const setApiKey = (key: string, settings: AiSettings) => invoke<void>("set_api_key", { key, settings });
export const listModels = (settings: AiSettings) => invoke<string[]>("list_models", { settings });
export const aiPropose = (content: string, existingTags: string[], categories: string[]) =>
  invoke<Proposal>("ai_propose", { content, existingTags, categories });

export interface LinkEntry {
  path: string;
  links: string[];
}
export const linkIndex = () => invoke<LinkEntry[]>("link_index");

export interface GitStatus {
  available: boolean;
  is_repo: boolean;
}
export interface Commit {
  hash: string;
  short: string;
  date: string;
  message: string;
}
export const gitStatus = () => invoke<GitStatus>("git_status");
export const gitInit = () => invoke<void>("git_init");
export const gitSnapshot = (message: string) => invoke<boolean>("git_snapshot", { message });
export const gitLog = (path: string) => invoke<Commit[]>("git_log", { path });
export const gitShow = (path: string, rev: string) => invoke<string>("git_show", { path, rev });

export interface ClaudeExisting {
  content: string;
  managed: boolean;
}
export const claudeDir = () => invoke<string>("claude_dir");
export const claudeRead = (kind: string, name: string) => invoke<ClaudeExisting | null>("claude_read", { kind, name });
export const claudeWrite = (kind: string, name: string, content: string) => invoke<string>("claude_write", { kind, name, content });

/** [path of the MCP server binary, whether it exists] */
export const mcpInfo = () => invoke<[string, boolean]>("mcp_info");

export interface SemanticStatus {
  total_notes: number;
  indexed_notes: number;
  chunks: number;
  current: boolean;
}
export const semanticStatus = () => invoke<SemanticStatus>("semantic_status");
export const semanticReindex = () => invoke<{ embedded: number; removed: number; total: number }>("semantic_reindex");
export const semanticSearch = (query: string, k = 12) => invoke<(SearchHit & { score: number })[]>("semantic_search", { query, k });

export const exportWrite = (path: string, data: Uint8Array) => invoke<void>("export_write", { path, data: Array.from(data) });
export const importRead = (path: string) => invoke<ArrayBuffer>("import_read", { path });
