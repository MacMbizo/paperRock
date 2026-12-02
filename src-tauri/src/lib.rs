use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{Emitter, Manager, State};

mod ai;
mod claude;
mod claude_setup;
mod embed;
mod git;
mod growth;
pub mod hub;
pub mod ide_setup;
pub mod mcp;
mod memory;
pub mod nudge;
mod semantic_memory;
use ai::is_local_url;
mod library;
pub mod skills_engine;

#[derive(Default)]
struct Workspace(Mutex<Option<PathBuf>>);

#[derive(Default)]
struct LastImportScan(Mutex<Option<skills_engine::ImportScanResult>>);

#[derive(Default)]
struct WatcherInner {
    stop: Option<Arc<AtomicBool>>,
    self_writes: Arc<Mutex<HashMap<String, Instant>>>,
}

#[derive(Default)]
struct WorkspaceWatcher(Mutex<WatcherInner>);

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
struct WorkspaceChanged {
    tree_changed: bool,
    modified: Vec<String>,
}

#[derive(Serialize)]
struct RenameResult {
    from: String,
    to: String,
    updated_links: usize,
}

impl WorkspaceWatcher {
    fn mark_self_write(&self, rel: &str) {
        let inner = self.0.lock().unwrap();
        mark_self_write_in(&inner.self_writes, rel);
    }

    fn restart(&self, root: PathBuf, app: tauri::AppHandle) {
        let (stop, self_writes) = {
            let mut inner = self.0.lock().unwrap();
            if let Some(prev) = inner.stop.take() {
                prev.store(true, Ordering::Relaxed);
            }
            let stop = Arc::new(AtomicBool::new(false));
            inner.stop = Some(Arc::clone(&stop));
            (stop, Arc::clone(&inner.self_writes))
        };
        std::thread::spawn(move || {
            let mut prev = snapshot_workspace(&root);
            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(1500));
                if stop.load(Ordering::Relaxed) {
                    break;
                }
                let next = snapshot_workspace(&root);
                let mut sw = self_writes.lock().unwrap();
                sw.retain(|_, t| t.elapsed() < Duration::from_millis(2500));
                if let Some(ev) = diff_snapshots(&prev, &next, &sw) {
                    let _ = app.emit("workspace-changed", ev);
                }
                prev = next;
            }
        });
    }
}

fn mark_self_write_in(map: &Arc<Mutex<HashMap<String, Instant>>>, rel: &str) {
    let mut sw = map.lock().unwrap();
    sw.retain(|_, t| t.elapsed() < Duration::from_millis(2500));
    sw.insert(rel.replace('\\', "/"), Instant::now());
}

fn collect_watched_files(root: &Path, dir: &Path, out: &mut HashMap<String, (u64, u128)>) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        if p.is_dir() {
            collect_watched_files(root, &p, out);
        } else if name == "_schema.yaml" || p.extension().and_then(|x| x.to_str()) == Some("md") {
            let meta = fs::metadata(&p).ok();
            let len = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let mtime = meta
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis())
                .unwrap_or(0);
            out.insert(rel_string(root, &p), (len, mtime));
        }
    }
}

fn snapshot_workspace(root: &Path) -> HashMap<String, (u64, u128)> {
    let mut out = HashMap::new();
    if root.is_dir() {
        collect_watched_files(root, root, &mut out);
    }
    out
}

fn diff_snapshots(
    prev: &HashMap<String, (u64, u128)>,
    next: &HashMap<String, (u64, u128)>,
    ignored: &HashMap<String, Instant>,
) -> Option<WorkspaceChanged> {
    let mut tree_changed = false;
    let mut modified = vec![];
    for k in prev.keys() {
        if !next.contains_key(k) && !ignored.contains_key(k) {
            tree_changed = true;
            break;
        }
    }
    if !tree_changed {
        for k in next.keys() {
            if !prev.contains_key(k) && !ignored.contains_key(k) {
                tree_changed = true;
                break;
            }
        }
    }
    for (k, v) in next {
        if let Some(old_v) = prev.get(k) {
            if old_v != v && !ignored.contains_key(k) {
                modified.push(k.clone());
            }
        }
    }
    modified.sort();
    if tree_changed || !modified.is_empty() {
        Some(WorkspaceChanged { tree_changed, modified })
    } else {
        None
    }
}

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

fn norm_ws_path(p: &str) -> String {
    let s = p.replace('\\', "/");
    let trimmed = s.trim_end_matches('/');
    if trimmed.is_empty() && !s.is_empty() { "/".into() } else { trimmed.to_lowercase() }
}

fn push_recent(list: Vec<String>, path: &str, cap: usize) -> Vec<String> {
    let key = norm_ws_path(path);
    let mut out = Vec::with_capacity(cap.min(list.len() + 1));
    out.push(path.to_string());
    for item in list {
        if norm_ws_path(&item) != key {
            out.push(item);
            if out.len() >= cap {
                break;
            }
        }
    }
    out.truncate(cap);
    out
}

#[tauri::command]
fn get_recent_workspaces(app: tauri::AppHandle) -> Vec<String> {
    let v = memory_settings_value(&app);
    let mut items: Vec<String> = v
        .get("recent_workspaces")
        .and_then(|x| x.as_array())
        .map(|arr| arr.iter().filter_map(|i| i.as_str().map(String::from)).collect())
        .unwrap_or_default();
    if items.is_empty() {
        if let Some(last) = v.get("last_workspace").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
            items.push(last.to_string());
        }
    }
    items.into_iter().filter(|p| Path::new(p).is_dir()).collect()
}

#[tauri::command]
fn open_workspace(path: String, ws: State<Workspace>, watcher: State<WorkspaceWatcher>, app: tauri::AppHandle) -> Result<Vec<TreeNode>, String> {
    let p = PathBuf::from(&path);
    if !p.is_dir() {
        return Err("not a directory".into());
    }
    let tree = build_tree(&p, &p);
    *ws.0.lock().unwrap() = Some(p.clone());
    let existing_recent: Vec<String> = memory_settings_value(&app)
        .get("recent_workspaces")
        .and_then(|x| x.as_array())
        .map(|arr| arr.iter().filter_map(|i| i.as_str().map(String::from)).collect())
        .unwrap_or_default();
    let recent = push_recent(existing_recent, &path, 8);
    let _ = put_memory_setting(&app, "last_workspace", serde_json::json!(&path));
    let _ = put_memory_setting(&app, "recent_workspaces", serde_json::json!(recent));
    watcher.restart(p, app);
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
fn write_note(path: String, content: String, ws: State<Workspace>, watcher: State<WorkspaceWatcher>) -> Result<(), String> {
    let r = root(&ws)?;
    let target = resolve(&r, &path)?;
    watcher.mark_self_write(&path);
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
fn create_note(path: String, ws: State<Workspace>, watcher: State<WorkspaceWatcher>) -> Result<(), String> {
    let r = root(&ws)?;
    let target = resolve(&r, &path)?;
    if target.exists() {
        return Err("already exists".into());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    watcher.mark_self_write(&path);
    fs::write(&target, "").map_err(|e| e.to_string())
}

#[tauri::command]
fn create_folder(path: String, ws: State<Workspace>, watcher: State<WorkspaceWatcher>) -> Result<(), String> {
    let r = root(&ws)?;
    watcher.mark_self_write(&path);
    fs::create_dir_all(resolve(&r, &path)?).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_entry(path: String, ws: State<Workspace>, watcher: State<WorkspaceWatcher>) -> Result<(), String> {
    let r = root(&ws)?;
    let target = resolve(&r, &path)?;
    if target.is_dir() {
        let mut files = vec![];
        collect_md(&target, &mut files);
        for f in files {
            watcher.mark_self_write(&rel_string(&r, &f));
        }
        let schema = target.join("_schema.yaml");
        if schema.is_file() {
            watcher.mark_self_write(&rel_string(&r, &schema));
        }
        fs::remove_dir_all(target).map_err(|e| e.to_string())
    } else {
        watcher.mark_self_write(&path);
        fs::remove_file(target).map_err(|e| e.to_string())
    }
}

fn strip_md_ext(s: &str) -> &str {
    if s.len() >= 3 && s[s.len() - 3..].eq_ignore_ascii_case(".md") {
        &s[..s.len() - 3]
    } else {
        s
    }
}

fn stem_of_rel(rel: &str) -> &str {
    strip_md_ext(rel.rsplit('/').next().unwrap_or(rel))
}

fn dir_of_rel(rel: &str) -> &str {
    rel.rsplit_once('/').map(|(d, _)| d).unwrap_or("")
}

/// Same link resolution rules as `src/lib/links.ts` so bare links resolve deterministically.
fn resolve_link_rel<'a>(target: &str, paths: &'a [String], from: Option<&str>) -> Option<&'a str> {
    let t = strip_md_ext(target.split('#').next().unwrap_or("").trim()).to_lowercase();
    if t.is_empty() {
        return None;
    }
    let mut hits: Vec<&'a str> = paths
        .iter()
        .filter(|p| {
            let no_ext = strip_md_ext(p).to_lowercase();
            if t.contains('/') {
                no_ext == t || no_ext.ends_with(&format!("/{t}"))
            } else {
                stem_of_rel(p).to_lowercase() == t
            }
        })
        .map(String::as_str)
        .collect();
    if hits.len() <= 1 {
        return hits.into_iter().next();
    }
    let here = from.map(dir_of_rel).unwrap_or("");
    hits.sort_by(|a, b| {
        let sa = if dir_of_rel(a) == here { 0u8 } else { 1u8 };
        let sb = if dir_of_rel(b) == here { 0u8 } else { 1u8 };
        sa.cmp(&sb)
            .then_with(|| a.split('/').count().cmp(&b.split('/').count()))
            .then_with(|| a.cmp(b))
    });
    hits.into_iter().next()
}

fn rewrite_line_wikilinks(
    line: &str,
    note_old_rel: &str,
    moved: &[(String, String)],
    old_paths: &[String],
    new_paths: &[String],
    changed: &mut bool,
) -> String {
    let mut out = String::with_capacity(line.len());
    let mut in_code = false;
    let mut i = 0;
    let bytes = line.as_bytes();
    while i < bytes.len() {
        if bytes[i] == b'`' {
            in_code = !in_code;
            out.push('`');
            i += 1;
            continue;
        }
        if !in_code && line[i..].starts_with("[[") {
            if let Some(rel_end) = line[i + 2..].find("]]") {
                let inner = &line[i + 2..i + 2 + rel_end];
                if !inner.contains('[') && !inner.contains('`') && !inner.trim().is_empty() {
                    let (target_head, alias_part) = match inner.find('|') {
                        Some(idx) => (&inner[..idx], &inner[idx..]),
                        None => (inner, ""),
                    };
                    let (raw_target, head_part) = match target_head.find('#') {
                        Some(idx) => (&target_head[..idx], &target_head[idx..]),
                        None => (target_head, ""),
                    };
                    let trimmed = raw_target.trim();
                    if let Some(resolved_old) = resolve_link_rel(trimmed, old_paths, Some(note_old_rel)) {
                        if let Some((_, new_rel)) = moved.iter().find(|(old_r, _)| old_r == resolved_old) {
                            let new_stem = stem_of_rel(new_rel);
                            let stem_matches = new_paths
                                .iter()
                                .filter(|p| stem_of_rel(p).eq_ignore_ascii_case(new_stem))
                                .count();
                            let replacement = if trimmed.contains('/') || stem_matches > 1 {
                                strip_md_ext(new_rel)
                            } else {
                                new_stem
                            };
                            let next_inner = format!("{replacement}{head_part}{alias_part}");
                            if next_inner != inner {
                                out.push_str("[[");
                                out.push_str(&next_inner);
                                out.push_str("]]");
                                *changed = true;
                                i += 2 + rel_end + 2;
                                continue;
                            }
                        }
                    }
                }
            }
        }
        let ch = line[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn rewrite_wikilinks(
    text: &str,
    note_old_rel: &str,
    moved: &[(String, String)],
    old_paths: &[String],
    new_paths: &[String],
) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut in_fence = false;
    let mut changed = false;
    for line in text.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            out.push_str(line);
            continue;
        }
        if in_fence {
            out.push_str(line);
            continue;
        }
        out.push_str(&rewrite_line_wikilinks(line, note_old_rel, moved, old_paths, new_paths, &mut changed));
    }
    changed.then_some(out)
}

#[tauri::command]
fn rename_entry(from: String, to: String, ws: State<Workspace>, watcher: State<WorkspaceWatcher>) -> Result<RenameResult, String> {
    let r = root(&ws)?;
    let from_rel = from.replace('\\', "/").trim_end_matches('/').to_string();
    let to_rel = to.replace('\\', "/").trim_end_matches('/').to_string();
    let src = resolve(&r, &from_rel)?;
    let dest = resolve(&r, &to_rel)?;
    if !src.exists() {
        return Err("source does not exist".into());
    }
    if src.is_dir() && (to_rel == from_rel || to_rel.starts_with(&format!("{from_rel}/"))) {
        return Err("cannot move a folder into itself".into());
    }
    let case_only = from_rel != to_rel && from_rel.eq_ignore_ascii_case(&to_rel);
    if !case_only && dest.exists() {
        return Err("destination exists".into());
    }

    let mut before_files = vec![];
    collect_md(&r, &mut before_files);
    let old_paths: Vec<String> = before_files.iter().map(|f| rel_string(&r, f)).collect();

    let mut moved: Vec<(String, String)> = vec![];
    if src.is_dir() {
        for old_r in &old_paths {
            if let Some(suffix) = old_r.strip_prefix(&format!("{from_rel}/")) {
                moved.push((old_r.clone(), format!("{to_rel}/{suffix}")));
            }
        }
        let schema_old = src.join("_schema.yaml");
        if schema_old.is_file() {
            watcher.mark_self_write(&format!("{from_rel}/_schema.yaml"));
            watcher.mark_self_write(&format!("{to_rel}/_schema.yaml"));
        }
    } else if from_rel.to_lowercase().ends_with(".md") && to_rel.to_lowercase().ends_with(".md") {
        moved.push((from_rel.clone(), to_rel.clone()));
    } else {
        watcher.mark_self_write(&from_rel);
        watcher.mark_self_write(&to_rel);
    }

    for (o, n) in &moved {
        watcher.mark_self_write(o);
        watcher.mark_self_write(n);
    }

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&src, &dest).map_err(|e| e.to_string())?;

    let mut updated_links = 0usize;
    if !moved.is_empty() {
        let mut after_files = vec![];
        collect_md(&r, &mut after_files);
        let new_paths: Vec<String> = after_files.iter().map(|f| rel_string(&r, f)).collect();
        for f in after_files {
            let new_rel = rel_string(&r, &f);
            let old_rel = moved
                .iter()
                .find(|(_, n)| *n == new_rel)
                .map(|(o, _)| o.as_str())
                .unwrap_or(new_rel.as_str());
            let Ok(text) = fs::read_to_string(&f) else { continue };
            if let Some(next_text) = rewrite_wikilinks(&text, old_rel, &moved, &old_paths, &new_paths) {
                watcher.mark_self_write(&new_rel);
                let tmp = f.with_extension("md.tmp");
                fs::write(&tmp, next_text).map_err(|e| e.to_string())?;
                fs::rename(&tmp, &f).map_err(|e| e.to_string())?;
                updated_links += 1;
            }
        }
    }

    Ok(RenameResult { from: from_rel, to: to_rel, updated_links })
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
        .or_else(|| ai::key_envs(settings).iter().find_map(|v| std::env::var(v).ok().filter(|k| !k.is_empty())))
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

// ---- memory vault ---------------------------------------------------------------

fn memory_settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("memory-settings.json"))
}

fn memory_settings_value(app: &tauri::AppHandle) -> serde_json::Value {
    memory_settings_path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}))
}

/// Set one key in memory-settings.json, keeping the others.
fn put_memory_setting(app: &tauri::AppHandle, key: &str, value: serde_json::Value) -> Result<(), String> {
    let mut v = memory_settings_value(app);
    v[key] = value;
    fs::write(memory_settings_path(app)?, v.to_string()).map_err(|e| e.to_string())
}

fn saved_vault(app: &tauri::AppHandle) -> Option<PathBuf> {
    let v = memory_settings_value(app);
    v.get("vault").and_then(|p| p.as_str()).filter(|p| !p.is_empty()).map(PathBuf::from)
}

#[derive(Serialize)]
struct MemoryInfo {
    /// configured vault folder, if any
    vault: Option<String>,
    /// suggested folder for a new vault
    suggested: String,
    status: memory::Status,
}

fn memory_info_for(app: &tauri::AppHandle) -> MemoryInfo {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default();
    let vault = saved_vault(app);
    let status = vault.as_deref().map(memory::status).unwrap_or_else(|| memory::status(Path::new("")));
    MemoryInfo { vault: vault.map(|v| v.to_string_lossy().to_string()), suggested: Path::new(&home).join("paperRock-memory").to_string_lossy().to_string(), status }
}

#[tauri::command]
fn memory_info(app: tauri::AppHandle) -> MemoryInfo {
    memory_info_for(&app)
}

/// Use `path` as the memory vault, creating it (and a git repo) if it is not one yet.
#[tauri::command]
fn memory_setup(app: tauri::AppHandle, path: String) -> Result<MemoryInfo, String> {
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() || !p.is_absolute() {
        return Err("choose a full folder path".into());
    }
    memory::init_vault(&p)?;
    put_memory_setting(&app, "vault", serde_json::json!(p.to_string_lossy()))?;
    Ok(memory_info_for(&app))
}

#[tauri::command]
fn memory_set_mode(app: tauri::AppHandle, mode: String) -> Result<MemoryInfo, String> {
    let v = saved_vault(&app).ok_or("no memory vault set up")?;
    memory::set_mode(&v, &mode)?;
    Ok(memory_info_for(&app))
}

/// Import Claude Code's own memory files into the vault. Returns (imported, skipped).
#[tauri::command]
fn memory_import_claude(app: tauri::AppHandle) -> Result<(usize, usize), String> {
    let v = saved_vault(&app).ok_or("no memory vault set up")?;
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| "no home folder".to_string())?;
    memory::import_claude(&v, &Path::new(&home).join(".claude").join("projects"))
}

fn vault_of(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    saved_vault(app).ok_or_else(|| "no memory vault set up".to_string())
}

#[tauri::command]
fn memory_list(app: tauri::AppHandle) -> Result<memory::Listing, String> {
    Ok(memory::list_all(&vault_of(&app)?))
}

#[tauri::command]
fn memory_digest(app: tauri::AppHandle) -> Result<Option<memory::Digest>, String> {
    // no vault yet is not an error: there is just nothing to review
    Ok(saved_vault(&app).filter(|v| v.join("_vault.yaml").is_file()).map(|v| memory::digest(&v)))
}

#[tauri::command]
fn memory_approve(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    memory::approve(&vault_of(&app)?, &slug)
}

#[tauri::command]
fn memory_reject(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    memory::reject(&vault_of(&app)?, &slug)
}

#[tauri::command]
fn memory_unapprove(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    memory::unapprove(&vault_of(&app)?, &slug)
}

#[tauri::command]
fn memory_unreject(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    memory::unreject(&vault_of(&app)?, &slug)
}

#[tauri::command]
async fn memory_bulk(app: tauri::AppHandle, action: String, slugs: Vec<String>) -> Result<memory::BulkResult, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || memory::bulk(&vault, &action, &slugs))
        .await
        .map_err(|e| format!("{e}"))?
}

#[tauri::command]
fn memory_edit(app: tauri::AppHandle, edit: memory::Edit) -> Result<(), String> {
    memory::edit(&vault_of(&app)?, edit)
}

#[tauri::command]
fn memory_confirm(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    memory::confirm(&vault_of(&app)?, &slug).map(|_| ())
}

#[tauri::command]
fn memory_forget(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    memory::forget(&vault_of(&app)?, &slug).map(|_| ())
}

#[tauri::command]
fn memory_mark_reviewed(app: tauri::AppHandle) -> Result<(), String> {
    memory::mark_reviewed(&vault_of(&app)?)
}

#[tauri::command]
fn memory_set_digest_days(app: tauri::AppHandle, days: u64) -> Result<(), String> {
    memory::set_digest_days(&vault_of(&app)?, days)
}

#[tauri::command]
fn memory_set_growth_status(app: tauri::AppHandle, slug: String, status: String, review_on: Option<String>) -> Result<(), String> {
    memory::set_growth_status(&vault_of(&app)?, &slug, &status, review_on.as_deref())
}

#[tauri::command]
fn memory_link_artifact(app: tauri::AppHandle, slug: String, target: String, mark_guardrailed: bool) -> Result<(), String> {
    memory::link_artifact(&vault_of(&app)?, &slug, &target, mark_guardrailed)
}

// ---- Claude Code setup (hook + CLAUDE.md) ---------------------------------------

fn claude_home() -> Result<PathBuf, String> {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| "no home folder".to_string())?;
    Ok(Path::new(&home).join(".claude"))
}

fn expected_hook(app: &tauri::AppHandle, include_local: bool) -> Result<String, String> {
    let vault = vault_of(app)?;
    let (exe, found) = mcp_info()?;
    if !found {
        return Err("the MCP server (paperrock-mcp) was not found next to the app".into());
    }
    Ok(claude_setup::hook_command(&exe, &vault.to_string_lossy(), include_local))
}

/// Whether Claude Code already has this app's memory server registered ("none" | "current" | "stale" | "unknown").
fn claude_json_path() -> Result<PathBuf, String> {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| "no home folder".to_string())?;
    Ok(Path::new(&home).join(".claude.json"))
}

fn mcp_fix_plan_for(app: &tauri::AppHandle, local_client: bool) -> Result<Vec<claude_setup::McpCmd>, String> {
    let vault = vault_of(app)?;
    let (exe, found) = mcp_info()?;
    if !found {
        return Err("the MCP server (paperrock-mcp) was not found next to the app".into());
    }
    Ok(claude_setup::mcp_fix_plan(&claude_json_path()?, &exe, &vault.to_string_lossy(), local_client))
}

/// The terminal commands the one-click fix would run, as readable lines.
#[tauri::command]
fn claude_mcp_fix_preview(app: tauri::AppHandle, local_client: bool) -> Result<Vec<String>, String> {
    Ok(mcp_fix_plan_for(&app, local_client)?.iter().map(|c| c.display()).collect())
}

/// Run those commands with the `claude` CLI. Only called after the user confirmed the preview.
#[tauri::command]
async fn claude_mcp_fix_run(app: tauri::AppHandle, local_client: bool) -> Result<Vec<String>, String> {
    let plan = mcp_fix_plan_for(&app, local_client)?;
    blocking(move || claude_setup::run_mcp_plan(&plan)).await
}

#[tauri::command]
fn claude_mcp_status(app: tauri::AppHandle) -> Result<String, String> {
    let vault = vault_of(&app)?;
    let (exe, _) = mcp_info()?;
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| "no home folder".to_string())?;
    Ok(claude_setup::mcp_registration(&Path::new(&home).join(".claude.json"), &exe, &vault.to_string_lossy()))
}

fn expected_nudge_hooks(app: &tauri::AppHandle, ws: &State<Workspace>, include_local: bool) -> Result<(String, String), String> {
    let vault = vault_of(app)?;
    let (exe, found) = mcp_info()?;
    if !found {
        return Err("the MCP server (paperrock-mcp) was not found next to the app".into());
    }
    let ws_open = ws.0.lock().unwrap().as_ref().map(|p| p.to_string_lossy().to_string());
    let ws_saved = memory_settings_value(app).get("last_workspace").and_then(|v| v.as_str()).map(String::from);
    let ws_path = ws_open.or(ws_saved);
    Ok((
        claude_setup::prompt_hook_command(&exe, &vault.to_string_lossy(), ws_path.as_deref(), include_local),
        claude_setup::tool_hook_command(&exe, &vault.to_string_lossy(), include_local),
    ))
}

#[tauri::command]
fn claude_setup_status(app: tauri::AppHandle, ws: State<Workspace>, include_local: bool) -> Result<claude_setup::Status, String> {
    let (prompt_cmd, tool_cmd) = expected_nudge_hooks(&app, &ws, include_local)?;
    Ok(claude_setup::status_all(&claude_home()?, &expected_hook(&app, include_local)?, Some(&prompt_cmd), Some(&tool_cmd)))
}

#[tauri::command]
fn claude_setup_preview(app: tauri::AppHandle, ws: State<Workspace>, include_local: bool, include_nudges: Option<bool>) -> Result<claude_setup::Preview, String> {
    let cmd = expected_hook(&app, include_local)?;
    if include_nudges.unwrap_or(false) {
        let (prompt_cmd, tool_cmd) = expected_nudge_hooks(&app, &ws, include_local)?;
        Ok(claude_setup::preview_all(&claude_home()?, &cmd, Some(prompt_cmd), Some(tool_cmd)))
    } else {
        Ok(claude_setup::preview(&claude_home()?, &cmd))
    }
}

/// Install (or update) the SessionStart hook, optional real-time nudge hooks, and the CLAUDE.md block. Only called after the user confirmed the preview.
#[tauri::command]
fn claude_setup_install(app: tauri::AppHandle, ws: State<Workspace>, include_local: bool, include_nudges: Option<bool>) -> Result<claude_setup::Status, String> {
    let dir = claude_home()?;
    let command = expected_hook(&app, include_local)?;
    let (prompt_cmd, tool_cmd) = expected_nudge_hooks(&app, &ws, include_local)?;
    claude_setup::install_hook(&dir, &command)?;
    if include_nudges.unwrap_or(false) {
        claude_setup::install_nudge_hooks(&dir, &prompt_cmd, &tool_cmd)?;
    } else {
        let _ = claude_setup::remove_nudge_hooks(&dir);
    }
    claude_setup::install_snippet(&dir)?;
    Ok(claude_setup::status_all(&dir, &command, Some(&prompt_cmd), Some(&tool_cmd)))
}

#[tauri::command]
fn claude_setup_remove(app: tauri::AppHandle, include_local: bool) -> Result<claude_setup::Status, String> {
    let dir = claude_home()?;
    claude_setup::remove_hook(&dir)?;
    claude_setup::remove_snippet(&dir)?;
    Ok(claude_setup::status(&dir, &expected_hook(&app, include_local)?))
}

#[tauri::command]
fn memory_set_cue(app: tauri::AppHandle, slug: String, nudge: String, cue: String, trigger: String, file_globs: Vec<String>) -> Result<(), String> {
    memory::set_cue(&vault_of(&app)?, &slug, &nudge, &cue, &trigger, file_globs)
}

#[tauri::command]
fn memory_test_nudge(
    app: tauri::AppHandle,
    ws: State<Workspace>,
    prompt: String,
    file_path: Option<String>,
    command: Option<String>,
    local_client: bool,
) -> Result<nudge::MatchResult, String> {
    let vault = vault_of(&app)?;
    let ws_open = ws.0.lock().unwrap().clone();
    let ws_saved = memory_settings_value(&app)
        .get("last_workspace")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from);
    let workspace = ws_open.or(ws_saved);
    let project = workspace
        .as_deref()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .map(String::from);

    let (mut llm_all, mut priv_all) = (vec![], vec![]);
    if !prompt.trim().is_empty() {
        let (l, p) = nudge::match_prompt_candidates(&vault, workspace.as_deref(), local_client, project.as_deref(), &prompt, true);
        llm_all.extend(l);
        priv_all.extend(p);
    }
    let fp = file_path.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let cmd = command.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if fp.is_some() || cmd.is_some() {
        let (l, p) = nudge::match_tool_candidates(&vault, local_client, project.as_deref(), "", fp, cmd);
        llm_all.extend(l);
        priv_all.extend(p);
    }
    let empty = std::collections::HashSet::new();
    let (llm, private) = nudge::apply_budget(llm_all, priv_all, &empty, &empty);
    let context = nudge::format_context(&llm);
    Ok(nudge::MatchResult { llm, private, context })
}

#[tauri::command]
fn memory_nudge_activity(app: tauri::AppHandle) -> Result<Vec<nudge::ActivityEntry>, String> {
    Ok(nudge::recent_activity(&vault_of(&app)?))
}

#[tauri::command]
fn memory_nudge_feedback(app: tauri::AppHandle, id: String, action: String) -> Result<(), String> {
    nudge::record_feedback(&vault_of(&app)?, &id, &action)
}

// ---- vault skills & agents library -------------------------------------------------

#[tauri::command]
fn vault_library_list(app: tauri::AppHandle, ws: State<Workspace>) -> Result<Vec<library::Item>, String> {
    let vault = vault_of(&app).ok();
    let workspace = ws.0.lock().unwrap().clone();
    if vault.is_none() && workspace.is_none() {
        return Ok(vec![]);
    }
    Ok(library::scan_combined(vault.as_deref(), workspace.as_deref()))
}

#[tauri::command]
fn vault_skill_save(
    app: tauri::AppHandle,
    kind: String,
    name: String,
    description: String,
    body: String,
    tools: Vec<String>,
    model: String,
    tags: Vec<String>,
    origin: Option<String>,
    source_repo: Option<String>,
    source_commit: Option<String>,
    category: Option<String>,
    pinned: Option<bool>,
    argument_hint: Option<String>,
) -> Result<library::Item, String> {
    library::save_vault_item_full(
        &vault_of(&app)?,
        &kind,
        &name,
        &description,
        &body,
        &tools,
        &model,
        &tags,
        origin.as_deref().unwrap_or("user"),
        source_repo.as_deref().unwrap_or(""),
        source_commit.as_deref().unwrap_or(""),
        category.as_deref().unwrap_or(""),
        pinned.unwrap_or(false),
        argument_hint.as_deref(),
    )
}

#[tauri::command]
fn vault_skill_rename(app: tauri::AppHandle, kind: String, old_name: String, new_name: String) -> Result<library::Item, String> {
    library::rename_vault_item(&vault_of(&app)?, &kind, &old_name, &new_name)
}

#[tauri::command]
async fn vault_skills_bulk_delete(app: tauri::AppHandle, targets: Vec<(String, String)>) -> Result<Vec<library::Trashed>, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || library::delete_vault_items_bulk(&vault, &targets))
        .await
        .map_err(|e| format!("bulk delete failed: {e}"))?
}

#[tauri::command]
async fn vault_skills_restore(app: tauri::AppHandle, items: Vec<library::Trashed>) -> Result<usize, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || library::restore_vault_items(&vault, &items))
        .await
        .map_err(|e| format!("restore failed: {e}"))?
}

#[tauri::command]
async fn vault_skills_bulk_update(
    app: tauri::AppHandle,
    targets: Vec<(String, String)>,
    category: Option<String>,
    pinned: Option<bool>,
) -> Result<usize, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || library::update_vault_items_bulk(&vault, &targets, category.as_deref(), pinned))
        .await
        .map_err(|e| format!("bulk update failed: {e}"))?
}

#[tauri::command]
fn vault_skill_delete(app: tauri::AppHandle, kind: String, name: String) -> Result<(), String> {
    library::delete_vault_item(&vault_of(&app)?, &kind, &name)
}

#[tauri::command]
fn memory_unlink_artifact(app: tauri::AppHandle, slug: String, target: String) -> Result<(), String> {
    memory::unlink_artifact(&vault_of(&app)?, &slug, &target)
}

#[tauri::command]
async fn skills_synthesize(app: tauri::AppHandle) -> Result<skills_engine::SynthesizeResult, String> {
    let vault = vault_of(&app)?;
    let (settings, local) = analysis_settings(&app);
    let key = api_key(&settings);
    skills_engine::synthesize(&vault, &settings, key, local).await
}

#[tauri::command]
async fn skills_scan_source(
    app: tauri::AppHandle,
    last_scan: State<'_, LastImportScan>,
    source: String,
) -> Result<skills_engine::ImportScanResult, String> {
    let vault = vault_of(&app)?;
    let res = tauri::async_runtime::spawn_blocking(move || skills_engine::scan_source(&vault, &source))
        .await
        .map_err(|e| format!("scan failed: {e}"))??;
    *last_scan.0.lock().unwrap() = Some(res.clone());
    Ok(res)
}

#[tauri::command]
async fn skills_import_items(
    app: tauri::AppHandle,
    items: Vec<skills_engine::ImportRequestItem>,
) -> Result<skills_engine::ImportResult, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || skills_engine::import_items(&vault, items))
        .await
        .map_err(|e| format!("import failed: {e}"))?
}

#[tauri::command]
async fn skills_import_selected(
    app: tauri::AppHandle,
    last_scan: State<'_, LastImportScan>,
    keys: Vec<String>,
) -> Result<skills_engine::ImportResult, String> {
    let vault = vault_of(&app)?;
    let scan = last_scan
        .0
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "Scan a repository or folder first.".to_string())?;
    let wanted: std::collections::HashSet<String> = keys.into_iter().collect();
    if wanted.is_empty() {
        return Err("Select at least one skill, agent or command to import.".into());
    }
    let items: Vec<skills_engine::ImportRequestItem> = scan
        .items
        .into_iter()
        .filter(|c| wanted.contains(&format!("{}:{}", c.kind, c.name)))
        .map(|c| skills_engine::ImportRequestItem {
            kind: c.kind,
            name: c.name,
            description: c.description,
            tools: c.tools,
            model: c.model,
            tags: c.tags,
            body: c.body,
            source_repo: scan.source.clone(),
            source_commit: scan.commit.clone(),
            argument_hint: c.argument_hint,
        })
        .collect();
    tauri::async_runtime::spawn_blocking(move || skills_engine::import_items(&vault, items))
        .await
        .map_err(|e| format!("import failed: {e}"))?
}

// ---- projects and creating memories ------------------------------------------------

#[tauri::command]
fn memory_projects(app: tauri::AppHandle) -> Result<Vec<memory::ProjectInfo>, String> {
    Ok(memory::projects(&vault_of(&app)?))
}

/// The text that would go into a project's CLAUDE.md (shareable notes only).
#[tauri::command]
fn memory_project_preview(app: tauri::AppHandle, project: String) -> Result<String, String> {
    Ok(memory::project_block(&vault_of(&app)?, &project))
}

/// Write (or refresh) the paperRock block in `<folder>/CLAUDE.md`. Everything else in that file is left alone.
#[tauri::command]
fn memory_project_write(app: tauri::AppHandle, project: String, folder: String, target: Option<String>) -> Result<String, String> {
    let dir = PathBuf::from(folder.trim());
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("choose an existing project folder".into());
    }
    let t = memory::target(target.as_deref().unwrap_or("claude")).ok_or("unknown target")?;
    let block = memory::project_block(&vault_of(&app)?, &project);
    let path = dir.join(t.path);
    // a brand-new file gets the tool's required header (e.g. Cursor rule frontmatter); an existing one keeps its own
    let content = if path.exists() { block } else { format!("{}{}", t.header, block) };
    claude_setup::put_block(&path, memory::PROJECT_START, memory::PROJECT_END, &content)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn memory_targets() -> Vec<memory::TargetInfo> {
    memory::targets()
}

fn user_home() -> Result<PathBuf, String> {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map(PathBuf::from)
        .map_err(|_| "no home folder".to_string())
}

fn appdata_dir() -> Option<PathBuf> {
    std::env::var("APPDATA").ok().filter(|s| !s.trim().is_empty()).map(PathBuf::from)
}

#[tauri::command]
fn ide_mcp_statuses(app: tauri::AppHandle, local_client: Option<bool>) -> Result<Vec<ide_setup::IdeClientStatus>, String> {
    let vault = vault_of(&app)?;
    let (exe, _) = mcp_info()?;
    Ok(ide_setup::status_all(
        &user_home()?,
        appdata_dir().as_deref(),
        &exe,
        &vault.to_string_lossy(),
        local_client.unwrap_or(false),
    ))
}

#[tauri::command]
fn ide_mcp_install(app: tauri::AppHandle, client_id: String, local_client: bool) -> Result<ide_setup::IdeClientStatus, String> {
    let vault = vault_of(&app)?;
    let (exe, found) = mcp_info()?;
    if !found {
        return Err("the MCP server (paperrock-mcp) was not found next to the app".into());
    }
    ide_setup::install_client(
        &user_home()?,
        appdata_dir().as_deref(),
        &client_id,
        &exe,
        &vault.to_string_lossy(),
        local_client,
    )
}

#[tauri::command]
fn ide_mcp_remove(app: tauri::AppHandle, client_id: String, local_client: bool) -> Result<ide_setup::IdeClientStatus, String> {
    let vault = vault_of(&app)?;
    let (exe, _) = mcp_info()?;
    ide_setup::remove_client(
        &user_home()?,
        appdata_dir().as_deref(),
        &client_id,
        &exe,
        &vault.to_string_lossy(),
        local_client,
    )
}

#[tauri::command]
fn memory_briefing_preview(
    app: tauri::AppHandle,
    ws: State<Workspace>,
    project: Option<String>,
    domain: Option<String>,
    local_client: bool,
) -> Result<String, String> {
    let vault = vault_of(&app)?;
    let workspace = ws.0.lock().unwrap().clone();
    Ok(mcp::preview_briefing(
        &vault,
        workspace.as_deref(),
        local_client,
        project.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        domain.as_deref().map(str::trim).filter(|s| !s.is_empty()),
    ))
}

#[tauri::command]
fn memory_vault_history(app: tauri::AppHandle, limit: Option<usize>) -> Result<Vec<git::Commit>, String> {
    let vault = vault_of(&app)?;
    git::log_all(&vault, limit.unwrap_or(80))
}

#[tauri::command]
fn memory_supersede(app: tauri::AppHandle, keep_slug: String, replace_slug: String) -> Result<(), String> {
    memory::supersede(&vault_of(&app)?, &keep_slug, &replace_slug)
}

#[tauri::command]
fn hub_list(app: tauri::AppHandle) -> Result<Vec<hub::HubResource>, String> {
    match saved_vault(&app).filter(|v| v.join("_vault.yaml").is_file()) {
        Some(v) => Ok(hub::scan(&v)),
        None => Ok(vec![]),
    }
}

#[tauri::command]
async fn hub_ingest(
    app: tauri::AppHandle,
    sources: String,
    default_stack: Option<String>,
) -> Result<hub::HubIngestResult, String> {
    let vault = vault_of(&app)?;
    let stack = default_stack.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || hub::ingest_sources(&vault, &sources, &stack))
        .await
        .map_err(|e| format!("hub ingest failed: {e}"))
}

#[tauri::command]
fn hub_save(app: tauri::AppHandle, resource: hub::HubResource) -> Result<hub::HubResource, String> {
    hub::save_resource(&vault_of(&app)?, resource)
}

#[tauri::command]
fn hub_delete(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    hub::delete_resource(&vault_of(&app)?, &slug)
}

#[tauri::command]
async fn hub_sync(app: tauri::AppHandle, slug: String) -> Result<hub::HubResource, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || hub::sync_resource(&vault, &slug))
        .await
        .map_err(|e| format!("hub sync failed: {e}"))?
}

#[tauri::command]
fn hub_read_subitem(app: tauri::AppHandle, slug: String, item: String) -> Result<(hub::SubItem, String), String> {
    hub::read_subitem(&vault_of(&app)?, &slug, &item)
}

#[tauri::command]
async fn hub_reindex_all(app: tauri::AppHandle, reorganize_stacks: bool) -> Result<Vec<hub::HubResource>, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || hub::reindex_all(&vault, reorganize_stacks))
        .await
        .map_err(|e| format!("hub reindex failed: {e}"))?
}

#[tauri::command]
fn hub_recipes_list(app: tauri::AppHandle) -> Result<Vec<hub::HubRecipe>, String> {
    Ok(hub::scan_recipes(&vault_of(&app)?))
}

#[tauri::command]
fn hub_recipe_save(app: tauri::AppHandle, recipe: hub::HubRecipe) -> Result<hub::HubRecipe, String> {
    hub::save_recipe(&vault_of(&app)?, recipe)
}

#[tauri::command]
fn hub_recipe_delete(app: tauri::AppHandle, slug: String) -> Result<(), String> {
    hub::delete_recipe(&vault_of(&app)?, &slug)
}

#[tauri::command]
fn hub_bootstrap_recipes(app: tauri::AppHandle) -> Result<Vec<hub::HubRecipe>, String> {
    hub::bootstrap_recipes(&vault_of(&app)?)
}

#[tauri::command]
fn hub_promote_subitem(
    app: tauri::AppHandle,
    slug: String,
    item: String,
    custom_name: Option<String>,
) -> Result<library::Item, String> {
    hub::promote_subitem_to_skill(&vault_of(&app)?, &slug, &item, custom_name.as_deref())
}

#[tauri::command]
async fn hub_ai_organize(app: tauri::AppHandle) -> Result<hub::AiOrganizeProposal, String> {
    let vault = vault_of(&app)?;
    let settings = load_settings(&app);
    let key = if settings.provider == "ollama" { None } else { api_key(&settings) };
    hub::ai_organize(&vault, &settings, key).await
}

#[tauri::command]
fn hub_apply_ai_organize(
    app: tauri::AppHandle,
    stack_changes: Vec<hub::StackProposal>,
    recipes: Vec<hub::HubRecipe>,
) -> Result<(usize, usize), String> {
    hub::apply_ai_organization(&vault_of(&app)?, stack_changes, recipes)
}

#[tauri::command]
async fn hub_smart_ingest(app: tauri::AppHandle, sources: String) -> Result<hub::SmartIngestResult, String> {
    let vault = vault_of(&app)?;
    tauri::async_runtime::spawn_blocking(move || hub::smart_ingest(&vault, &sources))
        .await
        .map_err(|e| format!("smart ingest failed: {e}"))
}

#[tauri::command]
fn hub_plan(
    app: tauri::AppHandle,
    ws: State<Workspace>,
    task: String,
    local_client: Option<bool>,
) -> Result<hub::TaskPlanOverview, String> {
    let vault = vault_of(&app)?;
    let workspace = ws.0.lock().unwrap().clone();
    Ok(hub::plan_task_overview(
        &vault,
        workspace.as_deref(),
        &task,
        local_client.unwrap_or(false),
    ))
}

#[tauri::command]
fn memory_health(app: tauri::AppHandle) -> Result<memory::Health, String> {
    Ok(memory::health(&vault_of(&app)?))
}

#[derive(Deserialize)]
struct NewMemory {
    name: String,
    #[serde(rename = "type")]
    mtype: String,
    description: String,
    body: String,
    scope: String,
    #[serde(default)]
    trigger: String,
    #[serde(default)]
    tags: Vec<String>,
    surface: String,
    share: String,
}

/// A memory the user writes themselves: saved straight away as user-stated.
#[tauri::command]
fn memory_create(app: tauri::AppHandle, memory: NewMemory) -> Result<String, String> {
    let m = memory;
    let req = memory::Req {
        name: m.name,
        description: m.description,
        body: m.body,
        mtype: m.mtype,
        scope: Some(m.scope),
        tags: m.tags,
        surface: Some(m.surface),
        share: Some(m.share),
        confidence: None,
        explicit: true,
        origin: "app".into(),
        force: true,
        trigger: Some(m.trigger),
        linked: vec![],
    };
    match memory::remember(&vault_of(&app)?, req)? {
        memory::Outcome::Saved { slug, .. } | memory::Outcome::Queued { slug } | memory::Outcome::Similar { slug } => Ok(slug),
    }
}

// ---- growth analysis ---------------------------------------------------------------

/// Where the growth analysis would run, given the user's permission setting.
fn analysis_settings(app: &tauri::AppHandle) -> (ai::Settings, bool) {
    let allow = memory_settings_value(app).get("allow_cloud_analysis").and_then(|v| v.as_bool()).unwrap_or(false);
    let mut s = load_settings(app);
    if !allow {
        s.provider = "ollama".into();
    }
    // a model chosen just for the analysis (a bigger local model than the one used for quick summaries)
    if s.provider == "ollama" {
        if let Some(m) = memory_settings_value(app).get("analysis_model").and_then(|v| v.as_str()).filter(|m| !m.trim().is_empty()) {
            s.ollama_model = m.trim().to_string();
        }
    }
    let local = match s.provider.as_str() {
        "ollama" => is_local_url(&s.ollama_url),
        "openai" => is_local_url(&s.openai_url),
        _ => false,
    };
    (s, local)
}

#[derive(Serialize)]
struct GrowthInfo {
    allow_cloud: bool,
    /// "ollama" | "claude" | "gemini" | "openai"
    provider: String,
    model: String,
    /// the analysis runs on this machine
    local: bool,
    last_analysis: u64,
}

#[tauri::command]
fn memory_growth_info(app: tauri::AppHandle) -> Result<GrowthInfo, String> {
    let allow_cloud = memory_settings_value(&app).get("allow_cloud_analysis").and_then(|v| v.as_bool()).unwrap_or(false);
    let (s, local) = analysis_settings(&app);
    let model = match s.provider.as_str() {
        "ollama" => s.ollama_model.clone(),
        "gemini" => s.gemini_model.clone(),
        "openai" => s.openai_model.clone(),
        _ => s.claude_model.clone(),
    };
    let last_analysis = saved_vault(&app).filter(|v| v.join("_vault.yaml").is_file()).and_then(|v| memory::digest_last_analysis(&v)).unwrap_or(0);
    Ok(GrowthInfo { allow_cloud, provider: s.provider, model, local, last_analysis })
}

#[tauri::command]
fn memory_set_analysis_model(app: tauri::AppHandle, model: String) -> Result<(), String> {
    put_memory_setting(&app, "analysis_model", serde_json::json!(model.trim()))
}

#[tauri::command]
fn memory_set_allow_cloud(app: tauri::AppHandle, allow: bool) -> Result<(), String> {
    put_memory_setting(&app, "allow_cloud_analysis", serde_json::json!(allow))
}

#[derive(Serialize)]
struct AnalysisResult {
    proposed: usize,
    failed: Vec<String>,
    /// notes the model was shown
    sent: usize,
    /// notes held back by their sharing setting
    withheld: usize,
    local: bool,
    /// patterns the model suggested before the checks (so "none" can be told apart from "none survived")
    returned: usize,
}

/// Analyse the saved memories and propose growth entries to the Inbox. Runs locally unless the user allowed otherwise.
#[tauri::command]
async fn memory_analyse(app: tauri::AppHandle) -> Result<AnalysisResult, String> {
    let vault = vault_of(&app)?;
    let (settings, local) = analysis_settings(&app);
    let all = memory::scan(&vault);
    let existing: Vec<memory::Memory> = all.iter().filter(|m| m.mtype == "growth").cloned().collect();
    let input = growth::build_input(&all, &memory::today(), !local);
    if input.included < growth::MIN_NOTES {
        return Err(format!("only {} usable notes so far; save at least {} lessons, corrections or preferences first", input.included, growth::MIN_NOTES));
    }
    let key = if settings.provider == "ollama" { None } else { api_key(&settings) };
    let text = ai::complete_json(&settings, key, growth::system_prompt(), &growth::user_prompt(&input, &existing), &growth::schema(), 4096).await?;
    let raw = growth::parse(&text)?;
    let returned = raw.len();
    let entries = growth::clean(raw, &input.names, &existing);
    let applied = growth::apply(&vault, &entries);
    memory::mark_analysed(&vault)?;
    Ok(AnalysisResult { proposed: applied.proposed, failed: applied.failed, sent: input.included, withheld: input.withheld, local, returned })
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

/// Key for the embedding service: OpenAI-compatible and Gemini embeddings need one.
fn embed_key(settings: &ai::Settings) -> Option<String> {
    if !matches!(settings.embed_provider.as_str(), "openai" | "gemini") {
        return None;
    }
    let mut s = settings.clone();
    s.provider = settings.embed_provider.clone();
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

fn keyword_rank_notes(root: &Path, question: &str, k: usize) -> Vec<String> {
    let tokens: Vec<String> = question
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 3)
        .map(String::from)
        .collect();
    let mut files = vec![];
    collect_md(root, &mut files);
    let mut scored: Vec<(usize, String)> = files
        .into_iter()
        .map(|f| {
            let rel = rel_string(root, &f);
            let text = fs::read_to_string(&f).unwrap_or_default().to_lowercase();
            let rel_low = rel.to_lowercase();
            let mut score = 0usize;
            for tok in &tokens {
                if rel_low.contains(tok) {
                    score += 3;
                }
                if text.contains(tok) {
                    score += 1;
                }
            }
            (score, rel)
        })
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let hits: Vec<String> = scored.iter().filter(|(s, _)| *s > 0).take(k).map(|(_, r)| r.clone()).collect();
    if hits.is_empty() {
        scored.into_iter().take(k).map(|(_, r)| r).collect()
    } else {
        hits
    }
}

#[tauri::command]
async fn ai_ask_notes(question: String, ws: State<'_, Workspace>, app: tauri::AppHandle) -> Result<ai::AskAnswer, String> {
    if question.trim().is_empty() {
        return Err("ask a question first".into());
    }
    let r = root(&ws)?;
    let settings = load_settings(&app);
    let index = load_index(&index_path(&app, &r)?);
    let mut paths: Vec<String> = vec![];
    if !index.entries.is_empty() && index.provider == settings.embed_provider && index.model == settings.embed_model {
        if let Ok(mut vecs) = embed::embed(&settings, embed_key(&settings), &[question.clone()]).await {
            if let Some(qvec) = vecs.pop() {
                paths = embed::rank(&index, &qvec, 6).into_iter().map(|h| h.path).collect();
            }
        }
    }
    if paths.is_empty() {
        paths = keyword_rank_notes(&r, &question, 6);
    }
    let mut passages: Vec<(String, String)> = vec![];
    for p in paths {
        if let Ok(full) = fs::read_to_string(resolve(&r, &p)?) {
            let excerpt: String = full.chars().take(2500).collect();
            passages.push((p, excerpt));
        }
    }
    ai::ask_notes(&settings, api_key(&settings), &question, &passages).await
}

fn asset_mime(ext: &str) -> Option<&'static str> {
    match ext.to_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn sanitize_asset_name(name: &str) -> Result<(String, &'static str), String> {
    let p = Path::new(name);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let mime = asset_mime(&ext).ok_or_else(|| "unsupported image type (use png, jpg, webp, or gif)".to_string())?;
    let canonical_ext = if ext == "jpeg" { "jpg" } else { ext.as_str() };
    let raw_stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("image");
    let mut clean: String = raw_stem
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    clean = clean.trim_matches('-').to_string();
    if clean.is_empty() {
        clean = "image".into();
    }
    Ok((format!("{clean}.{canonical_ext}"), mime))
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = *chunk.get(1).unwrap_or(&0) as usize;
        let b2 = *chunk.get(2).unwrap_or(&0) as usize;
        out.push(TABLE[b0 >> 2] as char);
        out.push(TABLE[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        out.push(if chunk.len() > 1 { TABLE[((b1 & 0x0f) << 2) | (b2 >> 6)] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[b2 & 0x3f] as char } else { '=' });
    }
    out
}

#[tauri::command]
fn save_asset(name: String, data: Vec<u8>, ws: State<Workspace>) -> Result<String, String> {
    if data.is_empty() {
        return Err("image is empty".into());
    }
    if data.len() > 15_728_640 {
        return Err("image is too large (limit 15 MB)".into());
    }
    let r = root(&ws)?;
    let (clean_name, _) = sanitize_asset_name(&name)?;
    let (stem, ext) = clean_name.rsplit_once('.').unwrap_or(("image", "png"));
    let stamp = UNIX_EPOCH.elapsed().map(|d| d.as_millis()).unwrap_or(0);
    let rel = format!("assets/{stem}-{stamp}.{ext}");
    let dest = resolve(&r, &rel)?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = dest.with_extension("tmp");
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
    Ok(rel)
}

#[tauri::command]
fn read_asset_data_url(path: String, ws: State<Workspace>) -> Result<String, String> {
    let r = root(&ws)?;
    let target = resolve(&r, &path)?;
    let ext = target.extension().and_then(|e| e.to_str()).unwrap_or("");
    let mime = asset_mime(ext).ok_or_else(|| "unsupported image extension".to_string())?;
    let bytes = fs::read(&target).map_err(|e| e.to_string())?;
    Ok(format!("data:{mime};base64,{}", base64_encode(&bytes)))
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
        .manage(WorkspaceWatcher::default())
        .manage(LastImportScan::default())
        .invoke_handler(tauri::generate_handler![
            open_workspace,
            get_recent_workspaces,
            list_tree,
            read_note,
            write_note,
            read_folder_notes,
            link_index,
            mcp_info,
            memory_info,
            memory_setup,
            memory_set_mode,
            memory_import_claude,
            memory_list,
            memory_growth_info,
            memory_set_allow_cloud,
            memory_set_analysis_model,
            memory_analyse,
            memory_projects,
            memory_project_preview,
            memory_project_write,
            memory_targets,
            ide_mcp_statuses,
            ide_mcp_install,
            ide_mcp_remove,
            memory_briefing_preview,
            memory_vault_history,
            memory_supersede,
            hub_list,
            hub_ingest,
            hub_save,
            hub_delete,
            hub_sync,
            hub_read_subitem,
            hub_reindex_all,
            hub_recipes_list,
            hub_recipe_save,
            hub_recipe_delete,
            hub_bootstrap_recipes,
            hub_promote_subitem,
            hub_ai_organize,
            hub_apply_ai_organize,
            hub_smart_ingest,
            hub_plan,
            memory_health,
            memory_create,
            claude_mcp_status,
            claude_mcp_fix_preview,
            claude_mcp_fix_run,
            claude_setup_status,
            claude_setup_preview,
            claude_setup_install,
            claude_setup_remove,
            memory_digest,
            memory_approve,
            memory_reject,
            memory_unapprove,
            memory_unreject,
            memory_bulk,
            memory_edit,
            memory_confirm,
            memory_forget,
            memory_mark_reviewed,
            memory_set_digest_days,
            memory_set_growth_status,
            memory_link_artifact,
            memory_set_cue,
            memory_test_nudge,
            memory_nudge_activity,
            memory_nudge_feedback,
            vault_library_list,
            vault_skill_save,
            vault_skill_rename,
            vault_skill_delete,
            vault_skills_bulk_delete,
            vault_skills_restore,
            vault_skills_bulk_update,
            memory_unlink_artifact,
            skills_synthesize,
            skills_scan_source,
            skills_import_items,
            skills_import_selected,
            export_write,
            import_read,
            save_asset,
            read_asset_data_url,
            semantic_status,
            semantic_reindex,
            semantic_search,
            ai_ask_notes,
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
    fn local_urls_are_recognised() {
        for u in ["http://localhost:11434", "http://127.0.0.1:11434/v1", "http://[::1]:11434", "localhost", "HTTP://LOCALHOST/x"] {
            assert!(is_local_url(u), "{u}");
        }
        for u in ["https://api.openai.com/v1", "http://192.168.1.50:11434", "https://localhost.evil.com/v1", "http://user@evil.com", "https://x.com/localhost"] {
            assert!(!is_local_url(u), "{u}");
        }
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

    #[test]
    fn recent_workspaces_dedups_caps_and_orders_most_recent_first() {
        let out = push_recent(
            vec!["c:/notes/".into(), "C:\\Projects\\Alpha".into(), "C:/Beta".into()],
            "C:\\projects\\alpha",
            3,
        );
        assert_eq!(out, ["C:\\projects\\alpha", "c:/notes/", "C:/Beta"]);

        let capped = push_recent(vec!["a".into(), "b".into(), "c".into()], "d", 3);
        assert_eq!(capped, ["d", "a", "b"]);
    }

    #[test]
    fn rename_entry_rewrites_wikilinks_preserving_alias_heading_and_code_blocks() {
        let old_paths = vec!["Alpha.md".into(), "Other.md".into()];
        let new_paths = vec!["Beta.md".into(), "Other.md".into()];
        let moved = vec![("Alpha.md".into(), "Beta.md".into())];
        let src = "See [[Alpha]] and [[Alpha#Heading|My Alias]]!\n`[[Alpha]]` stays code\n```\n[[Alpha]]\n```\n";
        let got = rewrite_wikilinks(src, "Other.md", &moved, &old_paths, &new_paths).unwrap();
        assert_eq!(
            got,
            "See [[Beta]] and [[Beta#Heading|My Alias]]!\n`[[Alpha]]` stays code\n```\n[[Alpha]]\n```\n"
        );
    }

    #[test]
    fn rename_folder_rewrites_nested_links() {
        let old_paths = vec!["docs/Spec.md".into(), "docs/Plan.md".into(), "Index.md".into()];
        let new_paths = vec!["archive/Spec.md".into(), "archive/Plan.md".into(), "Index.md".into()];
        let moved = vec![
            ("docs/Spec.md".into(), "archive/Spec.md".into()),
            ("docs/Plan.md".into(), "archive/Plan.md".into()),
        ];
        let got = rewrite_wikilinks("Link [[docs/Spec#V1]] and [[Plan]]", "Index.md", &moved, &old_paths, &new_paths).unwrap();
        assert_eq!(got, "Link [[archive/Spec#V1]] and [[Plan]]");

        let same_note_no_change = rewrite_wikilinks("See [[Spec]]", "docs/Plan.md", &moved, &old_paths, &new_paths);
        assert!(same_note_no_change.is_none());
    }

    #[test]
    fn diff_snapshots_detects_external_edits_and_ignores_self_writes() {
        let prev = HashMap::from([("a.md".into(), (10, 100)), ("b.md".into(), (20, 100))]);
        let next = HashMap::from([("a.md".into(), (15, 200)), ("b.md".into(), (25, 200)), ("c.md".into(), (5, 200))]);
        let ignored = HashMap::from([("b.md".into(), Instant::now()), ("c.md".into(), Instant::now())]);
        let ev = diff_snapshots(&prev, &next, &ignored).unwrap();
        assert!(!ev.tree_changed);
        assert_eq!(ev.modified, vec!["a.md".to_string()]);

        let ev2 = diff_snapshots(&prev, &next, &HashMap::new()).unwrap();
        assert!(ev2.tree_changed);
        assert_eq!(ev2.modified, vec!["a.md".to_string(), "b.md".to_string()]);
    }

    #[test]
    fn asset_name_sanitization_and_base64_encoding() {
        assert_eq!(sanitize_asset_name("My Diagram (2).JPEG").unwrap(), ("My-Diagram--2.jpg".into(), "image/jpeg"));
        assert!(sanitize_asset_name("script.svg").is_err());
        assert_eq!(base64_encode(b"hello"), "aGVsbG8=");
        assert_eq!(base64_encode(b"hi"), "aGk=");
    }
}
