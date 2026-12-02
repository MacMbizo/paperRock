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

export interface RenameResult {
  from: string;
  to: string;
  updated_links: number;
}
export interface WorkspaceChanged {
  tree_changed: boolean;
  modified: string[];
}

export const pickFolder = async (): Promise<string | null> => {
  const r = await open({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
};

export const openWorkspace = (path: string) => invoke<TreeNode[]>("open_workspace", { path });
export const getRecentWorkspaces = () => invoke<string[]>("get_recent_workspaces");
export const listTree = () => invoke<TreeNode[]>("list_tree");
export const readNote = (path: string) => invoke<string>("read_note", { path });
export const writeNote = (path: string, content: string) => invoke<void>("write_note", { path, content });
export const createNote = (path: string) => invoke<void>("create_note", { path });
export const createFolder = (path: string) => invoke<void>("create_folder", { path });
export const deleteEntry = (path: string) => invoke<void>("delete_entry", { path });
export const renameEntry = (from: string, to: string) => invoke<RenameResult>("rename_entry", { from, to });
export const searchNotes = (query: string) => invoke<SearchHit[]>("search", { query });
export const readFolderNotes = (dir: string) => invoke<NoteFile[]>("read_folder_notes", { dir });

export interface AiSettings {
  provider: "claude" | "gemini" | "openai" | "ollama";
  claude_model: string;
  gemini_model: string;
  ollama_url: string;
  ollama_model: string;
  openai_url: string;
  openai_model: string;
  embed_provider: "ollama" | "gemini" | "openai";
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
  /** growth lifecycle: "" (active) | "focus" | "guardrailed" | "parked" | "graduated" */
  status: string;
  /** YYYY-MM-DD check-in date for "focus" growth entries */
  review_on: string;
  /** linked rules or workspace notes ("memory:<slug>" | "note:<path>") */
  linked: string[];
  /** live ambient nudge mode: "" | "apply" | "whisper" | "coach" | "guardrail" | "private" */
  nudge: string;
  /** neutral 1-line operational hint safe for live injection */
  cue: string;
  /** file globs or command/event triggers (e.g. "*.tsx", "git-commit") */
  file_globs: string[];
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
  focus_due: number;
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
  nudge?: string;
  cue?: string;
  file_globs?: string[];
}
export const memoryList = () => invoke<MemoryListing>("memory_list");
export const memoryDigest = () => invoke<MemoryDigest | null>("memory_digest");
export const memoryApprove = (slug: string) => invoke<void>("memory_approve", { slug });
export const memoryReject = (slug: string) => invoke<void>("memory_reject", { slug });
export const memoryUnapprove = (slug: string) => invoke<void>("memory_unapprove", { slug });
export const memoryUnreject = (slug: string) => invoke<void>("memory_unreject", { slug });
export interface BulkResult {
  done: string[];
  failed: { slug: string; reason: string }[];
}
/** Approve/reject (or undo either) many inbox items with one git commit. */
export const memoryBulk = (action: "approve" | "reject" | "unapprove" | "unreject", slugs: string[]) =>
  invoke<BulkResult>("memory_bulk", { action, slugs });
export const memoryEdit = (edit: MemoryEdit) => invoke<void>("memory_edit", { edit });
export const memoryConfirm = (slug: string) => invoke<void>("memory_confirm", { slug });
export const memoryForget = (slug: string) => invoke<void>("memory_forget", { slug });
export const memoryMarkReviewed = () => invoke<void>("memory_mark_reviewed");
export const memorySetDigestDays = (days: number) => invoke<void>("memory_set_digest_days", { days });
export const memorySetGrowthStatus = (slug: string, status: string, reviewOn?: string | null) =>
  invoke<void>("memory_set_growth_status", { slug, status, reviewOn: reviewOn ?? null });
export const memoryLinkArtifact = (slug: string, target: string, markGuardrailed = false) =>
  invoke<void>("memory_link_artifact", { slug, target, markGuardrailed });

export interface NudgeMatch {
  id: string;
  source: "memory" | "skill" | string;
  name: string;
  mode: string;
  cue: string;
  matched_by: string;
  score: number;
}
export interface NudgeTestResult {
  llm: NudgeMatch[];
  private: NudgeMatch[];
  context: string;
}
export const memorySetCue = (slug: string, nudge: string, cue: string, trigger: string, fileGlobs: string[]) =>
  invoke<void>("memory_set_cue", { slug, nudge, cue, trigger, fileGlobs });
export const memoryTestNudge = (prompt: string, filePath: string | null, command: string | null, localClient: boolean) =>
  invoke<NudgeTestResult>("memory_test_nudge", { prompt, filePath, command, localClient });

export interface ClaudeSetupStatus {
  hook: "none" | "current" | "outdated" | "error";
  prompt_hook: "none" | "current" | "outdated" | "error";
  tool_hook: "none" | "current" | "outdated" | "error";
  hook_command: string | null;
  claude_md: boolean;
  error: string | null;
}
export interface ClaudeSetupPreview {
  settings_path: string;
  claude_md_path: string;
  command: string;
  prompt_command: string | null;
  tool_command: string | null;
  snippet: string;
}
export const claudeSetupStatus = (includeLocal: boolean) => invoke<ClaudeSetupStatus>("claude_setup_status", { includeLocal });
export const claudeSetupPreview = (includeLocal: boolean, includeNudges = false) =>
  invoke<ClaudeSetupPreview>("claude_setup_preview", { includeLocal, includeNudges });
export const claudeSetupInstall = (includeLocal: boolean, includeNudges = false) =>
  invoke<ClaudeSetupStatus>("claude_setup_install", { includeLocal, includeNudges });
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
export interface MemoryConflict {
  a: Memory;
  b: Memory;
  reason: string;
}

export interface MemoryHealth {
  stale: Memory[];
  expired: Memory[];
  unused: Memory[];
  overlaps: [Memory, Memory][];
  low_confidence: Memory[];
  conflicts: MemoryConflict[];
  total: number;
}
export const memoryTargets = () => invoke<ExportTarget[]>("memory_targets");
export const memoryHealth = () => invoke<MemoryHealth>("memory_health");
export const memoryCreate = (memory: NewMemory) => invoke<string>("memory_create", { memory });
export const memorySupersede = (keepSlug: string, replaceSlug: string) =>
  invoke<void>("memory_supersede", { keepSlug, replaceSlug });
export const memoryBriefingPreview = (project?: string, domain?: string, localClient = false) =>
  invoke<string>("memory_briefing_preview", { project, domain, localClient });
export const memoryVaultHistory = (limit = 80) => invoke<Commit[]>("memory_vault_history", { limit });

export interface IdeClientStatus {
  id: string;
  name: string;
  config_path: string;
  detected: boolean;
  status: "current" | "stale" | "none" | "error";
  can_install: boolean;
  snippet: string;
  error: string | null;
}
export const ideMcpStatuses = (localClient = false) =>
  invoke<IdeClientStatus[]>("ide_mcp_statuses", { localClient });
export const ideMcpInstall = (clientId: string, localClient: boolean) =>
  invoke<IdeClientStatus>("ide_mcp_install", { clientId, localClient });
export const ideMcpRemove = (clientId: string, localClient: boolean) =>
  invoke<IdeClientStatus>("ide_mcp_remove", { clientId, localClient });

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

export interface AskAnswer {
  answer: string;
  citations: string[];
}
export const aiAskNotes = (question: string) => invoke<AskAnswer>("ai_ask_notes", { question });

export interface NudgeActivity {
  ts: number;
  id: string;
  name: string;
  source: string;
  mode: string;
  cue: string;
  matched_by: string;
  feedback?: string;
}
export const memoryNudgeActivity = () => invoke<NudgeActivity[]>("memory_nudge_activity");
export const memoryNudgeFeedback = (id: string, action: "helpful" | "noisy" | "snooze" | "disable") =>
  invoke<void>("memory_nudge_feedback", { id, action });

export const saveAsset = (name: string, data: Uint8Array) => invoke<string>("save_asset", { name, data: Array.from(data) });
export const readAssetDataUrl = (path: string) => invoke<string>("read_asset_data_url", { path });

/** Library item kinds: SKILL.md skills, agent role definitions and slash commands. */
export type LibraryKind = "skills" | "agents" | "commands";

export interface LibraryItem {
  kind: LibraryKind;
  name: string;
  description: string;
  tools: string[];
  model: string;
  body: string;
  path: string;
  source: "vault" | "workspace";
  tags: string[];
  updated: string;
  origin: string;
  source_repo: string;
  source_commit: string;
  category: string;
  pinned: boolean;
  synthesized: boolean;
  created: string;
  revision: number;
  /** Slash commands only: the argument hint, e.g. "[path]". */
  argument_hint: string;
}

export const vaultLibraryList = () => invoke<LibraryItem[]>("vault_library_list");
export const vaultSkillSave = (item: {
  kind: LibraryKind;
  name: string;
  description: string;
  body: string;
  tools?: string[];
  model?: string;
  tags?: string[];
  origin?: string;
  source_repo?: string;
  source_commit?: string;
  category?: string;
  pinned?: boolean;
  argument_hint?: string;
}) =>
  invoke<LibraryItem>("vault_skill_save", {
    kind: item.kind,
    name: item.name,
    description: item.description,
    body: item.body,
    tools: item.tools ?? [],
    model: item.model ?? "",
    tags: item.tags ?? [],
    origin: item.origin ?? "user",
    sourceRepo: item.source_repo ?? "",
    sourceCommit: item.source_commit ?? "",
    category: item.category ?? "",
    pinned: item.pinned ?? false,
    argumentHint: item.argument_hint ?? null,
  });
export const vaultSkillRename = (kind: LibraryKind, oldName: string, newName: string) =>
  invoke<LibraryItem>("vault_skill_rename", { kind, oldName, newName });
export const vaultSkillDelete = (kind: LibraryKind, name: string) =>
  invoke<void>("vault_skill_delete", { kind, name });
/** An entry a delete moved to the vault's `_trash/`; pass back to `vaultSkillsRestore` to undo. */
export interface Trashed {
  trash: string;
  original: string;
}
export const vaultSkillsBulkDelete = (targets: [string, string][]) =>
  invoke<Trashed[]>("vault_skills_bulk_delete", { targets });
export const vaultSkillsRestore = (items: Trashed[]) => invoke<number>("vault_skills_restore", { items });
export const vaultSkillsBulkUpdate = (
  targets: [string, string][],
  category?: string | null,
  pinned?: boolean | null,
) =>
  invoke<number>("vault_skills_bulk_update", {
    targets,
    category: category ?? null,
    pinned: pinned ?? null,
  });

export interface SkillProposal {
  name: string;
  action: "new" | "update";
  description: string;
  tags: string[];
  body: string;
  source_slugs: string[];
  source_names: string[];
  rationale: string;
  existing_body: string | null;
}

export interface SynthesizeResult {
  proposals: SkillProposal[];
  sent: number;
  withheld: number;
  local: boolean;
}

export interface ImportCandidate {
  kind: LibraryKind;
  name: string;
  description: string;
  tools: string[];
  model: string;
  tags: string[];
  body: string;
  rel_path: string;
  argument_hint: string;
  safety_flags: string[];
  already_in_vault: boolean;
  changed_from_vault: boolean;
  /** new | duplicate | up-to-date | update | edited | conflict | changed | clash (see lib/importStatus.ts) */
  status: string;
  duplicate_of: string;
  existing_source: string;
}

export interface ImportScanResult {
  source: string;
  is_git: boolean;
  commit: string;
  items: ImportCandidate[];
}

export interface ImportRequestItem {
  kind: LibraryKind;
  name: string;
  description: string;
  tools: string[];
  model: string;
  tags: string[];
  body: string;
  source_repo: string;
  source_commit: string;
}

export interface ImportFailure {
  name: string;
  reason: string;
}

export interface ImportResult {
  imported: LibraryItem[];
  failed: ImportFailure[];
}

export const memoryUnlinkArtifact = (slug: string, target: string) =>
  invoke<void>("memory_unlink_artifact", { slug, target });
export const skillsSynthesize = () => invoke<SynthesizeResult>("skills_synthesize");
export const skillsScanSource = (source: string) => invoke<ImportScanResult>("skills_scan_source", { source });
export const skillsImportItems = (items: ImportRequestItem[]) => invoke<ImportResult>("skills_import_items", { items });
export const skillsImportSelected = (keys: string[]) => invoke<ImportResult>("skills_import_selected", { keys });

export interface HubSubItem {
  name: string;
  title: string;
  description: string;
  rel_path: string;
  tags: string[];
}

export type HubKind = "skill" | "reference" | "library" | "tool";

export interface HubResource {
  slug: string;
  name: string;
  kind: HubKind;
  stack: string;
  stack_locked: boolean;
  role: string;
  description: string;
  repo: string;
  commit: string;
  install_cmd: string;
  run_cmd: string;
  tags: string[];
  pinned: boolean;
  cached: boolean;
  subitems: HubSubItem[];
  safety_flags: string[];
  updated: string;
  body: string;
}

export interface HubRecipeStep {
  resource: string;
  role: string;
  instruction: string;
  item: string;
}

export interface HubRecipe {
  slug: string;
  name: string;
  description: string;
  stack: string;
  triggers: string[];
  steps: HubRecipeStep[];
  pinned: boolean;
}

export interface StackProposal {
  slug: string;
  current_stack: string;
  proposed_stack: string;
  proposed_role: string;
  reason: string;
}

export interface AiOrganizeProposal {
  stack_changes: StackProposal[];
  recipes: HubRecipe[];
  provider: string;
  model: string;
}

export interface SmartIngestPlaybookItem {
  kind: LibraryKind;
  name: string;
  stack: string;
}

export interface SmartIngestSourceSummary {
  source: string;
  route: "playbooks" | "toolkit";
  reason: string;
  stack: string;
  toolkit_slug: string | null;
  subitem_count: number;
  embedded_playbooks: number;
  imported_playbooks: SmartIngestPlaybookItem[];
  skipped_duplicates: number;
  flagged_safety: string[];
}

export interface SmartIngestResult {
  sources: SmartIngestSourceSummary[];
  failed: HubIngestFailure[];
  recipes_count: number;
}

export interface HubIngestFailure {
  source: string;
  reason: string;
}

export interface HubIngestResult {
  imported: HubResource[];
  failed: HubIngestFailure[];
}

export const hubList = () => invoke<HubResource[]>("hub_list");
export const hubIngest = (sources: string, defaultStack?: string) =>
  invoke<HubIngestResult>("hub_ingest", { sources, defaultStack });
export const hubSave = (resource: HubResource) => invoke<HubResource>("hub_save", { resource });
export const hubDelete = (slug: string) => invoke<void>("hub_delete", { slug });
export const hubSync = (slug: string) => invoke<HubResource>("hub_sync", { slug });
export const hubReadSubitem = (slug: string, item: string) =>
  invoke<[HubSubItem, string]>("hub_read_subitem", { slug, item });
export const hubReindexAll = (reorganizeStacks: boolean) =>
  invoke<HubResource[]>("hub_reindex_all", { reorganizeStacks });
export const hubRecipesList = () => invoke<HubRecipe[]>("hub_recipes_list");
export const hubRecipeSave = (recipe: HubRecipe) => invoke<HubRecipe>("hub_recipe_save", { recipe });
export const hubRecipeDelete = (slug: string) => invoke<void>("hub_recipe_delete", { slug });
export const hubBootstrapRecipes = () => invoke<HubRecipe[]>("hub_bootstrap_recipes");
export const hubPromoteSubitem = (slug: string, item: string, customName?: string) =>
  invoke<LibraryItem>("hub_promote_subitem", { slug, item, customName });
export const hubAiOrganize = () => invoke<AiOrganizeProposal>("hub_ai_organize");
export const hubApplyAiOrganize = (stackChanges: StackProposal[], recipes: HubRecipe[]) =>
  invoke<[number, number]>("hub_apply_ai_organize", { stackChanges, recipes });
export interface HubSearchHit {
  resource_slug: string;
  resource_name: string;
  kind: HubKind | string;
  stack: string;
  description: string;
  matched_subitem: HubSubItem | null;
  score: number;
}

export interface TaskPlanTasteNote {
  slug: string;
  description: string;
  body: string;
}

export interface TaskPlanPlaybook {
  kind: LibraryKind | string;
  name: string;
  description: string;
  stack: string;
  score: number;
}

export interface TaskPlanOverview {
  task: string;
  recipes: HubRecipe[];
  resources: HubSearchHit[];
  playbooks: TaskPlanPlaybook[];
  taste_notes: TaskPlanTasteNote[];
  routed_tokens: number;
  naive_tokens: number;
}

export const hubSmartIngest = (sources: string) => invoke<SmartIngestResult>("hub_smart_ingest", { sources });
export const hubPlan = (task: string, localClient = false) =>
  invoke<TaskPlanOverview>("hub_plan", { task, localClient });
