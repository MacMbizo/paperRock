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

export interface MemoryStatus {
  exists: boolean;
  mode: "review" | "balanced" | "auto";
  total: number;
  by_type: [string, number][];
  inbox: number;
  is_repo: boolean;
}
export interface MemoryInfo {
  vault: string | null;
  suggested: string;
  status: MemoryStatus;
}
export const memoryInfo = () => invoke<MemoryInfo>("memory_info");
export const memorySetup = (path: string) => invoke<MemoryInfo>("memory_setup", { path });
export const memorySetMode = (mode: string) => invoke<MemoryInfo>("memory_set_mode", { mode });
export const memoryImportClaude = () => invoke<[number, number]>("memory_import_claude");

export interface Memory {
  slug: string;
  name: string;
  description: string;
  mtype: string;
  scope: string;
  surface: "always" | "digest" | "silent";
  share: "any" | "local-only" | "never";
  confidence: "high" | "medium" | "low";
  source: string;
  origin: string;
  created: string;
  last_confirmed: string;
  expires: string;
  tags: string[];
  updates: string;
  /** lessons: when this applies */
  trigger: string;
  body: string;
}
export interface InboxItem {
  proposal: Memory;
  existing: Memory | null;
}
export interface MemoryListing {
  saved: Memory[];
  inbox: InboxItem[];
}
export interface MemoryDigest {
  inbox: number;
  new: Memory[];
  updated: Memory[];
  always: string[];
  stale: number;
  digest_days: number;
  due: boolean;
  last_review: number;
  growth_due: boolean;
  last_analysis: number;
}
export interface MemoryEdit {
  slug: string;
  inbox: boolean;
  type: string;
  description: string;
  body: string;
  scope: string;
  surface: string;
  share: string;
  confidence: string;
  tags: string[];
  expires: string;
  trigger: string;
}
export const memoryList = () => invoke<MemoryListing>("memory_list");
export const memoryDigest = () => invoke<MemoryDigest | null>("memory_digest");
export const memoryApprove = (slug: string) => invoke<void>("memory_approve", { slug });
export const memoryReject = (slug: string) => invoke<void>("memory_reject", { slug });
export const memoryUnapprove = (slug: string) => invoke<void>("memory_unapprove", { slug });
export const memoryUnreject = (slug: string) => invoke<void>("memory_unreject", { slug });
export const memoryEdit = (edit: MemoryEdit) => invoke<void>("memory_edit", { edit });
export const memoryConfirm = (slug: string) => invoke<void>("memory_confirm", { slug });
export const memoryForget = (slug: string) => invoke<void>("memory_forget", { slug });
export const memoryMarkReviewed = () => invoke<void>("memory_mark_reviewed");
export const memorySetDigestDays = (days: number) => invoke<void>("memory_set_digest_days", { days });

export interface ClaudeSetupStatus {
  hook: "none" | "current" | "outdated" | "error";
  hook_command: string | null;
  claude_md: boolean;
  error: string | null;
}
export interface ClaudeSetupPreview {
  settings_path: string;
  claude_md_path: string;
  command: string;
  snippet: string;
}
export const claudeSetupStatus = (includeLocal: boolean) => invoke<ClaudeSetupStatus>("claude_setup_status", { includeLocal });
export const claudeSetupPreview = (includeLocal: boolean) => invoke<ClaudeSetupPreview>("claude_setup_preview", { includeLocal });
export const claudeSetupInstall = (includeLocal: boolean) => invoke<ClaudeSetupStatus>("claude_setup_install", { includeLocal });
export const claudeSetupRemove = (includeLocal: boolean) => invoke<ClaudeSetupStatus>("claude_setup_remove", { includeLocal });

export interface ProjectInfo {
  name: string;
  count: number;
}
export interface NewMemory {
  name: string;
  type: string;
  description: string;
  body: string;
  scope: string;
  trigger: string;
  tags: string[];
  surface: string;
  share: string;
}
export const memoryProjects = () => invoke<ProjectInfo[]>("memory_projects");
export const memoryProjectPreview = (project: string) => invoke<string>("memory_project_preview", { project });
export const memoryProjectWrite = (project: string, folder: string, target: string) => invoke<string>("memory_project_write", { project, folder, target });
export interface ExportTarget {
  id: string;
  label: string;
  path: string;
}
export interface MemoryHealth {
  stale: Memory[];
  expired: Memory[];
  unused: Memory[];
  overlaps: [Memory, Memory][];
  low_confidence: Memory[];
  total: number;
}
export const memoryTargets = () => invoke<ExportTarget[]>("memory_targets");
export const memoryHealth = () => invoke<MemoryHealth>("memory_health");
export const memoryCreate = (memory: NewMemory) => invoke<string>("memory_create", { memory });

export interface GrowthInfo {
  allow_cloud: boolean;
  provider: string;
  model: string;
  local: boolean;
  last_analysis: number;
}
export interface AnalysisResult {
  proposed: number;
  failed: string[];
  sent: number;
  withheld: number;
  local: boolean;
  returned: number;
}
export const memoryGrowthInfo = () => invoke<GrowthInfo>("memory_growth_info");
export const memorySetAllowCloud = (allow: boolean) => invoke<void>("memory_set_allow_cloud", { allow });
export const memorySetAnalysisModel = (model: string) => invoke<void>("memory_set_analysis_model", { model });
export const memoryAnalyse = () => invoke<AnalysisResult>("memory_analyse");

export type McpRegistration = "none" | "current" | "stale" | "unknown";
export const claudeMcpStatus = () => invoke<McpRegistration>("claude_mcp_status");

export const claudeMcpFixPreview = (localClient: boolean) => invoke<string[]>("claude_mcp_fix_preview", { localClient });
export const claudeMcpFixRun = (localClient: boolean) => invoke<string[]>("claude_mcp_fix_run", { localClient });
