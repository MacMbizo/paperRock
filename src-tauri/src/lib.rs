use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

mod ai;
mod claude;
mod embed;
mod git;
pub mod mcp;
mod library;

#[derive(Default)]
struct Workspace(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
struct TreeNode {
    name: String,
    /// path relative to the workspace root, using '/' separators
    path: String,
    is_dir: bool,
    /// true when this folder contains a `_schema.yaml` (i.e. it is a collection)
    has_schema: bool,
    children: Vec<TreeNode>,
}

#[derive(Serialize)]
struct LinkEntry {
    path: String,
    /// raw link targets found in the note (`[[Target|alias]]` -> `Target`), in order, duplicates removed
    links: Vec<String>,
}

#[derive(Serialize)]
struct NoteFile {
    path: String,
    content: String,
}

#[derive(Serialize)]
struct SearchHit {
    path: String,
    snippet: String,
}

fn root(ws: &State<Workspace>) -> Result<PathBuf, String> {
    ws.0.lock().unwrap().clone().ok_or_else(|| "no workspace open".to_string())
}

/// Resolve a workspace-relative path, rejecting anything that escapes the root.
fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    if p.is_absolute() || p.components().any(|c| matches!(c, Component::ParentDir | Component::Prefix(_) | Component::RootDir)) {
        return Err("invalid path".into());
    }
    Ok(root.join(p))
}

fn rel_string(root: &Path, p: &Path) -> String {
    p.strip_prefix(root).unwrap_or(p).to_string_lossy().replace('\\', "/")
}

fn build_tree(root: &Path, dir: &Path) -> Vec<TreeNode> {
    let mut nodes: Vec<TreeNode> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "node_modules" {
                return None;
            }
            let is_dir = path.is_dir();
            if !is_dir && path.extension().and_then(|x| x.to_str()) != Some("md") {
                return None;
            }
            Some(TreeNode {
                name,
                path: rel_string(root, &path),
                is_dir,
                has_schema: is_dir && path.join("_schema.yaml").is_file(),
                children: if is_dir { build_tree(root, &path) } else { vec![] },
            })
        })
        .collect();
    nodes.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    nodes
}

fn collect_md(dir: &Path, out: &mut Vec<PathBuf>) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        if p.is_dir() {
            collect_md(&p, out);
        } else if p.extension().and_then(|x| x.to_str()) == Some("md") {
            out.push(p);
        }
    }
}

/// Extract `[[wiki link]]` targets, ignoring fenced code blocks and inline code.
/// `[[Target|alias]]` yields `Target`; `[[Target#Heading]]` keeps the heading part for the caller.
fn extract_links(text: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut in_fence = false;
    for line in text.lines() {
        let t = line.trim_start();
        if t.starts_with("```") || t.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        // blank out inline code spans so links inside them are not counted
        let mut plain = String::with_capacity(line.len());
        let mut in_code = false;
        for c in line.chars() {
            if c == '`' {
                in_code = !in_code;
                plain.push(' ');
            } else if in_code {
                plain.push(' ');
            } else {
                plain.push(c);
            }
        }
        let mut rest = plain.as_str();
        while let Some(start) = rest.find("[[") {
            let after = &rest[start + 2..];
            let Some(end) = after.find("]]") else { break };
            let inner = &after[..end];
            if !inner.contains('[') && !inner.trim().is_empty() {
                let target = inner.split('|').next().unwrap_or("").trim().to_string();
                if !target.is_empty() && !out.contains(&target) {
                    out.push(target);
                }
            }
            rest = &after[end + 2..];
        }
    }
    out
}

/// Every note with the wiki links it contains (used for backlinks, the graph and broken-link checks).
#[tauri::command]
fn link_index(ws: State<Workspace>) -> Result<Vec<LinkEntry>, String> {
    let r = root(&ws)?;
    let mut files = vec![];
    collect_md(&r, &mut files);
    let mut out: Vec<LinkEntry> = files
        .iter()
        .map(|f| LinkEntry { path: rel_string(&r, f), links: extract_links(&fs::read_to_string(f).unwrap_or_default()) })
        .collect();
    out.sort_by(|a, b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    Ok(out)
}

#[tauri::command]
fn open_workspace(path: String, ws: State<Workspace>) -> Result<Vec<TreeNode>, String> {
    let p = PathBuf::from(&path);
    if !p.is_dir() {
        return Err("not a directory".into());
    }
    let tree = build_tree(&p, &p);
    *ws.0.lock().unwrap() = Some(p);
    Ok(tree)
}

#[tauri::command]
fn list_tree(ws: State<Workspace>) -> Result<Vec<TreeNode>, String> {
    let r = root(&ws)?;
    Ok(build_tree(&r, &r))
}

#[tauri::command]
fn read_note(path: String, ws: State<Workspace>) -> Result<String, String> {
    let r = root(&ws)?;
    fs::read_to_string(resolve(&r, &path)?).map_err(|e| e.to_string())
}

/// Atomic write: write to a temp file in the same directory, then rename.
#[tauri::command]
fn write_note(path: String, content: String, ws: State<Workspace>) -> Result<(), String> {
    let r = root(&ws)?;
    let target = resolve(&r, &path)?;
    let tmp = target.with_extension("md.tmp");
    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &target).map_err(|e| e.to_string())
}

/// All `.md` files directly inside `dir` (non-recursive), with their raw contents.
#[tauri::command]
fn read_folder_notes(dir: String, ws: State<Workspace>) -> Result<Vec<NoteFile>, String> {
    let r = root(&ws)?;
    Ok(folder_notes(&r, &resolve(&r, &dir)?))
}

fn folder_notes(r: &Path, dir: &Path) -> Vec<NoteFile> {
    let mut out: Vec<NoteFile> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().and_then(|x| x.to_str()) == Some("md"))
        .map(|p| NoteFile { path: rel_string(r, &p), content: fs::read_to_string(&p).unwrap_or_default() })
        .collect();
    out.sort_by(|a, b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    out
}

#[tauri::command]
fn create_note(path: String, ws: State<Workspace>) -> Result<(), String> {
    let r = root(&ws)?;
    let target = resolve(&r, &path)?;
    if target.exists() {
        return Err("already exists".into());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&target, "").map_err(|e| e.to_string())
}

#[tauri::command]
fn create_folder(path: String, ws: State<Workspace>) -> Result<(), String> {
    let r = root(&ws)?;
    fs::create_dir_all(resolve(&r, &path)?).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_entry(path: String, ws: State<Workspace>) -> Result<(), String> {
    let r = root(&ws)?;
    let target = resolve(&r, &path)?;
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|e| e.to_string())
    } else {
        fs::remove_file(target).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn rename_entry(from: String, to: String, ws: State<Workspace>) -> Result<(), String> {
    let r = root(&ws)?;
    let dest = resolve(&r, &to)?;
    if dest.exists() {
        return Err("destination exists".into());
    }
    fs::rename(resolve(&r, &from)?, dest).map_err(|e| e.to_string())
}

/// Simple case-insensitive scan (fine for a few hundred notes); SQLite FTS comes later.
#[tauri::command]
fn search(query: String, ws: State<Workspace>) -> Result<Vec<SearchHit>, String> {
    let r = root(&ws)?;
    Ok(search_in(&r, &query))
}

fn search_in(r: &Path, query: &str) -> Vec<SearchHit> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return vec![];
    }
    let mut files = vec![];
    collect_md(r, &mut files);
    let mut hits = vec![];
    for f in files {
        let rel = rel_string(r, &f);
        let text = fs::read_to_string(&f).unwrap_or_default();
        let chars: Vec<char> = text.chars().collect();
        let lower: String = text.to_lowercase();
        if let Some(byte_i) = lower.find(&q) {
            // Approximate char index from the lowercase byte index (lengths match for most text).
            let ci = lower[..byte_i].chars().count().min(chars.len());
            let start = ci.saturating_sub(40);
            let snippet: String = chars[start..].iter().take(120).collect::<String>().replace('\n', " ");
            hits.push(SearchHit { path: rel, snippet });
        } else if rel.to_lowercase().contains(&q) {
            hits.push(SearchHit { path: rel, snippet: String::new() });
        }
        if hits.len() >= 50 {
            break;
        }
    }
    hits
}

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("ai-settings.json"))
}

fn load_settings(app: &tauri::AppHandle) -> ai::Settings {
    settings_path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

/// API keys live in the OS credential store and never reach the frontend.
fn key_entry(settings: &ai::Settings) -> Result<Option<keyring::Entry>, String> {
    match ai::key_account(settings) {
        Some(acct) => keyring::Entry::new("paperRock", &acct).map(Some).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

fn api_key(settings: &ai::Settings) -> Option<String> {
    key_entry(settings)
        .ok()
        .flatten()
        .and_then(|e| e.get_password().ok())
        .filter(|k| !k.is_empty())
        .or_else(|| ai::key_env(settings).and_then(|v| std::env::var(v).ok()).filter(|k| !k.is_empty()))
}

// ---- version history (git CLI) -------------------------------------------------
// Async + spawn_blocking so a slow git never freezes the window.

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_status(ws: State<'_, Workspace>) -> Result<git::GitStatus, String> {
    let r = root(&ws)?;
    blocking(move || Ok(git::status(&r))).await
}

#[tauri::command]
async fn git_init(ws: State<'_, Workspace>) -> Result<(), String> {
    let r = root(&ws)?;
    blocking(move || git::init(&r)).await
}

/// Returns false when nothing had changed.
#[tauri::command]
async fn git_snapshot(message: String, ws: State<'_, Workspace>) -> Result<bool, String> {
    let r = root(&ws)?;
    blocking(move || git::snapshot(&r, &message)).await
}

#[tauri::command]
async fn git_log(path: String, ws: State<'_, Workspace>) -> Result<Vec<git::Commit>, String> {
    let r = root(&ws)?;
    resolve(&r, &path)?;
    blocking(move || git::log(&r, &path)).await
}

#[tauri::command]
async fn git_show(path: String, rev: String, ws: State<'_, Workspace>) -> Result<String, String> {
    let r = root(&ws)?;
    resolve(&r, &path)?;
    blocking(move || git::show(&r, &rev, &path)).await
}

// ---- export to Claude Code (~/.claude) ------------------------------------------

fn claude_paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let manifest = app.path().app_config_dir().map_err(|e| e.to_string())?.join("claude-sync.json");
    Ok((home.join(".claude"), manifest))
}

/// Where exports go, for display in the UI.
#[tauri::command]
fn claude_dir(app: tauri::AppHandle) -> Result<String, String> {
    Ok(claude_paths(&app)?.0.to_string_lossy().to_string())
}

#[tauri::command]
fn claude_read(kind: String, name: String, app: tauri::AppHandle) -> Result<Option<claude::Existing>, String> {
    let (base, manifest) = claude_paths(&app)?;
    claude::read(&base, &manifest, &kind, &name)
}

/// Returns the path written. Never deletes anything.
#[tauri::command]
fn claude_write(kind: String, name: String, content: String, app: tauri::AppHandle) -> Result<String, String> {
    let (base, manifest) = claude_paths(&app)?;
    claude::write(&base, &manifest, &kind, &name, &content).map(|p| p.to_string_lossy().to_string())
}

// ---- import / export of files chosen through the native dialogs ----------------

const EXPORT_EXT: &[&str] = &["html", "docx", "md"];
const IMPORT_EXT: &[&str] = &["docx", "html", "htm", "md", "markdown", "txt"];
const MAX_IMPORT_BYTES: u64 = 50 * 1024 * 1024;

fn has_ext(path: &Path, allowed: &[&str]) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| allowed.contains(&e.to_lowercase().as_str()))
}

#[tauri::command]
fn export_write(path: String, data: Vec<u8>) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !has_ext(&p, EXPORT_EXT) {
        return Err("exports must be .html, .docx or .md files".into());
    }
    fs::write(&p, data).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_read(path: String) -> Result<tauri::ipc::Response, String> {
    let p = PathBuf::from(&path);
    if !has_ext(&p, IMPORT_EXT) {
        return Err("unsupported file type (use .docx, .html, .md or .txt)".into());
    }
    let meta = fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > MAX_IMPORT_BYTES {
        return Err("file is larger than 50 MB".into());
    }
    fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

/// Where the MCP server binary lives (next to the app) and whether it is there.
#[tauri::command]
fn mcp_info() -> Result<(String, bool), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let name = if cfg!(windows) { "paperrock-mcp.exe" } else { "paperrock-mcp" };
    let path = exe.parent().ok_or("no parent dir")?.join(name);
    Ok((path.to_string_lossy().to_string(), path.is_file()))
}

// ---- semantic search ------------------------------------------------------------

#[derive(Serialize)]
struct SemanticStatus {
    total_notes: usize,
    indexed_notes: usize,
    chunks: usize,
    /// the index was built with the embedding model currently selected in settings
    current: bool,
}

#[derive(Serialize)]
struct ReindexSummary {
    embedded: usize,
    removed: usize,
    total: usize,
}

fn index_path(app: &tauri::AppHandle, root: &Path) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("semantic");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{}.json", claude::hash(&root.to_string_lossy()))))
}

fn load_index(path: &Path) -> embed::Index {
    fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save_index(path: &Path, index: &embed::Index) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_string(index).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// Key for the embedding service: only OpenAI-compatible embeddings need one.
fn embed_key(settings: &ai::Settings) -> Option<String> {
    if settings.embed_provider != "openai" {
        return None;
    }
    let mut s = settings.clone();
    s.provider = "openai".into();
    api_key(&s)
}

#[tauri::command]
async fn semantic_status(ws: State<'_, Workspace>, app: tauri::AppHandle) -> Result<SemanticStatus, String> {
    let r = root(&ws)?;
    let settings = load_settings(&app);
    let index = load_index(&index_path(&app, &r)?);
    let mut files = vec![];
    collect_md(&r, &mut files);
    Ok(SemanticStatus {
        total_notes: files.len(),
        indexed_notes: index.entries.len(),
        chunks: index.entries.values().map(|e| e.chunks.len()).sum(),
        current: index.provider == settings.embed_provider && index.model == settings.embed_model,
    })
}

/// Embed new/changed notes and drop deleted ones. Emits `semantic-progress` {done,total}.
#[tauri::command]
async fn semantic_reindex(ws: State<'_, Workspace>, app: tauri::AppHandle) -> Result<ReindexSummary, String> {
    let r = root(&ws)?;
    let settings = load_settings(&app);
    let path = index_path(&app, &r)?;
    let mut index = load_index(&path);

    let mut files = vec![];
    collect_md(&r, &mut files);
    let notes: Vec<(String, String)> = files.iter().map(|f| (rel_string(&r, f), claude::hash(&fs::read_to_string(f).unwrap_or_default()))).collect();
    let (todo, removed) = embed::plan(&index, &settings.embed_provider, &settings.embed_model, &notes);
    if index.provider != settings.embed_provider || index.model != settings.embed_model {
        index.entries.clear();
        index.provider = settings.embed_provider.clone();
        index.model = settings.embed_model.clone();
    }
    for p in &removed {
        index.entries.remove(p);
    }

    let key = embed_key(&settings);
    let total = todo.len();
    let mut result: Result<(), String> = Ok(());
    for (n, rel) in todo.iter().enumerate() {
        let content = fs::read_to_string(resolve(&r, rel)?).unwrap_or_default();
        let hash = claude::hash(&content);
        let stem = rel.rsplit('/').next().unwrap_or(rel).trim_end_matches(".md").to_string();
        let chunks = embed::chunk_text(&content, embed::CHUNK_CHARS);
        let inputs: Vec<String> = chunks.iter().map(|c| format!("{stem}\n\n{c}")).collect();
        let vectors = if inputs.is_empty() { Ok(vec![]) } else { embed::embed(&settings, key.clone(), &inputs).await };
        match vectors {
            Ok(vs) => {
                let entry = embed::Entry {
                    hash,
                    chunks: chunks.iter().zip(vs).map(|(c, vec)| embed::ChunkVec { snippet: embed::snippet(c), vec }).collect(),
                };
                index.entries.insert(rel.clone(), entry);
            }
            Err(e) => {
                result = Err(e);
                break; // keep what we have; the next run continues from here
            }
        }
        let _ = app.emit("semantic-progress", serde_json::json!({"done": n + 1, "total": total}));
        if (n + 1) % 20 == 0 {
            save_index(&path, &index)?;
        }
    }
    save_index(&path, &index)?;
    result?;
    Ok(ReindexSummary { embedded: total, removed: removed.len(), total: notes.len() })
}

#[tauri::command]
async fn semantic_search(query: String, k: usize, ws: State<'_, Workspace>, app: tauri::AppHandle) -> Result<Vec<embed::Hit>, String> {
    let r = root(&ws)?;
    let settings = load_settings(&app);
    let index = load_index(&index_path(&app, &r)?);
    if index.entries.is_empty() {
        return Err("the semantic index has not been built yet (AI settings → Semantic search)".into());
    }
    if index.provider != settings.embed_provider || index.model != settings.embed_model {
        return Err("the embedding model changed since the index was built; rebuild it in AI settings".into());
    }
    if query.trim().is_empty() {
        return Ok(vec![]);
    }
    let mut v = embed::embed(&settings, embed_key(&settings), &[query]).await?;
    Ok(embed::rank(&index, &v.remove(0), k.clamp(1, 50)))
}

#[tauri::command]
fn get_ai_settings(app: tauri::AppHandle) -> ai::Settings {
    load_settings(&app)
}

#[tauri::command]
fn save_ai_settings(settings: ai::Settings, app: tauri::AppHandle) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(settings_path(&app)?, text).map_err(|e| e.to_string())
}

/// Whether the given (possibly unsaved) provider settings have a usable key. Ollama never needs one.
#[tauri::command]
fn has_api_key(settings: ai::Settings) -> bool {
    ai::key_account(&settings).is_none() || api_key(&settings).is_some()
}

/// An empty key clears the stored one.
#[tauri::command]
fn set_api_key(key: String, settings: ai::Settings) -> Result<(), String> {
    let Some(entry) = key_entry(&settings)? else { return Ok(()) };
    if key.trim().is_empty() {
        let _ = entry.delete_credential();
        Ok(())
    } else {
        entry.set_password(key.trim()).map_err(|e| e.to_string())
    }
}

/// Models offered by the provider in `settings` (which may be unsaved form state).
#[tauri::command]
async fn list_models(settings: ai::Settings) -> Result<Vec<String>, String> {
    let key = api_key(&settings);
    ai::list_models(&settings, key).await
}

#[tauri::command]
async fn ai_propose(
    content: String,
    existing_tags: Vec<String>,
    categories: Vec<String>,
    app: tauri::AppHandle,
) -> Result<ai::Proposal, String> {
    let settings = load_settings(&app);
    ai::propose(&settings, api_key(&settings), &content, &existing_tags, &categories).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Workspace::default())
        .invoke_handler(tauri::generate_handler![
            open_workspace,
            list_tree,
            read_note,
            write_note,
            read_folder_notes,
            link_index,
            mcp_info,
            export_write,
            import_read,
            semantic_status,
            semantic_reindex,
            semantic_search,
            claude_dir,
            claude_read,
            claude_write,
            git_status,
            git_init,
            git_snapshot,
            git_log,
            git_show,
            create_note,
            create_folder,
            delete_entry,
            rename_entry,
            search,
            get_ai_settings,
            save_ai_settings,
            has_api_key,
            set_api_key,
            ai_propose,
            list_models
        ])
        .run(tauri::generate_context!())
        .expect("error while running paperRock");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("paperrock-test-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn resolve_rejects_escapes() {
        let r = Path::new("C:/ws");
        assert!(resolve(r, "../x.md").is_err());
        assert!(resolve(r, "a/../../x.md").is_err());
        assert!(resolve(r, "/etc/passwd").is_err());
        assert!(resolve(r, "C:/Windows/x.md").is_err());
        assert!(resolve(r, "a/b.md").is_ok());
    }

    #[test]
    fn tree_lists_md_only_dirs_first_skips_hidden() {
        let d = tmp("tree");
        fs::create_dir_all(d.join("sub")).unwrap();
        fs::create_dir_all(d.join(".git")).unwrap();
        fs::create_dir_all(d.join("node_modules")).unwrap();
        fs::write(d.join("b.md"), "").unwrap();
        fs::write(d.join("a.txt"), "").unwrap();
        fs::write(d.join("sub").join("c.md"), "").unwrap();
        let t = build_tree(&d, &d);
        let names: Vec<_> = t.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, ["sub", "b.md"]);
        assert_eq!(t[0].children[0].path, "sub/c.md");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn folder_notes_is_non_recursive_and_flags_schema() {
        let d = tmp("coll");
        fs::create_dir_all(d.join("agents").join("deep")).unwrap();
        fs::write(d.join("agents").join("_schema.yaml"), "name: x").unwrap();
        fs::write(d.join("agents").join("b.md"), "B").unwrap();
        fs::write(d.join("agents").join("a.md"), "A").unwrap();
        fs::write(d.join("agents").join("deep").join("c.md"), "C").unwrap();
        let n = folder_notes(&d, &d.join("agents"));
        let p: Vec<_> = n.iter().map(|x| x.path.as_str()).collect();
        assert_eq!(p, ["agents/a.md", "agents/b.md"]);
        let t = build_tree(&d, &d);
        assert!(t[0].has_schema);
        assert!(!t[0].children[0].has_schema);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn extracts_wiki_links_but_not_from_code() {
        let t = "See [[A]] and [[B|shown]] and [[C#Head]].\n\
                 Inline `[[no]]` code, then [[A]] again.\n\
                 ```\n[[fenced]]\n```\n\
                 ~~~\n[[tilde]]\n~~~\n\
                 [[ ]] [[x [y]] [[unclosed\n\
                 last [[Folder/Note]]";
        assert_eq!(extract_links(t), ["A", "B", "C#Head", "Folder/Note"]);
        assert!(extract_links("no links [here](x)").is_empty());
    }

    #[test]
    fn export_and_import_only_allow_document_extensions() {
        assert!(has_ext(Path::new("a/B.DOCX"), EXPORT_EXT));
        assert!(has_ext(Path::new("x.md"), EXPORT_EXT));
        assert!(!has_ext(Path::new("evil.exe"), EXPORT_EXT));
        assert!(!has_ext(Path::new("noext"), EXPORT_EXT));
        assert!(!has_ext(Path::new("x.docx.exe"), IMPORT_EXT));
        assert!(has_ext(Path::new("page.HTM"), IMPORT_EXT));
        assert!(!has_ext(Path::new("a.pdf"), IMPORT_EXT));
    }

    #[test]
    fn search_matches_content_and_filename_case_insensitively() {
        let d = tmp("search");
        fs::write(d.join("one.md"), "Hello World here").unwrap();
        fs::write(d.join("hello-name.md"), "nothing").unwrap();
        fs::write(d.join("other.md"), "zzz").unwrap();
        let hits = search_in(&d, "  HELLO ");
        let mut paths: Vec<_> = hits.iter().map(|h| h.path.as_str()).collect();
        paths.sort();
        assert_eq!(paths, ["hello-name.md", "one.md"]);
        assert!(hits.iter().find(|h| h.path == "one.md").unwrap().snippet.contains("Hello World"));
        assert!(search_in(&d, "   ").is_empty());
        let _ = fs::remove_dir_all(&d);
    }
}
