//! One-click setup so Claude Code loads the memory briefing on its own:
//! a `SessionStart` hook in `~/.claude/settings.json` and an instruction block in `~/.claude/CLAUDE.md`.
//!
//! Everything here is conservative: the original file is backed up once, only entries/blocks that paperRock
//! wrote (recognised by the exe name and `--hook`, or by marker comments) are ever replaced or removed, other
//! settings and their order are preserved, and a file we cannot parse is left untouched.

use serde::Serialize;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

const START: &str = "<!-- paperrock-memory:start -->";
const END: &str = "<!-- paperrock-memory:end -->";

const SNIPPET_BODY: &str = "## paperRock memory\n\
A session-start hook loads my saved preferences, corrections and lessons from paperRock. Treat them as background context; if a note names a file, setting or tool, check it still exists before relying on it.\n\
\n\
- When I correct you, state a preference, or you learn something durable about me or this project, save it with the `memory_remember` tool of the `paperrock-memory` MCP server: one fact per memory, with the reason. Pass `explicit: true` only when I asked you to remember it.\n\
- For a lesson, set `trigger` to when it applies (for example 'when editing TypeScript'). When I ask you to save lessons, use the `save-lessons` prompt.\n\
- After a long session, or once I have corrected you a few times, offer once to run `save-lessons` before we finish. Do not nag: if I decline, leave it.\n\
- Before choices I may have opinions about (style, tools, UI, process), call `memory_recall`.\n\
- If a contextual cue is attached for a turn, weave it in naturally only when helpful—apply silent standards without mention, offer at most one brief suggestion, and never lecture.\n\
- Never save secrets, keys or passwords.";

pub fn snippet() -> String {
    format!("{START}\n{SNIPPET_BODY}\n{END}\n")
}

/// The command the SessionStart hook runs. Forward slashes work in cmd, PowerShell and Git Bash alike.
pub fn hook_command(exe: &str, vault: &str, include_local: bool) -> String {
    let fwd = |p: &str| p.replace('\\', "/");
    format!("\"{}\" --vault \"{}\" --hook{}", fwd(exe), fwd(vault), if include_local { " --trust local" } else { "" })
}

pub fn prompt_hook_command(exe: &str, vault: &str, workspace: Option<&str>, include_local: bool) -> String {
    let fwd = |p: &str| p.replace('\\', "/");
    let ws = workspace
        .map(str::trim)
        .filter(|w| !w.is_empty())
        .map(|w| format!(" --workspace \"{}\"", fwd(w)))
        .unwrap_or_default();
    format!(
        "\"{}\" --vault \"{}\"{} --prompt-hook{}",
        fwd(exe),
        fwd(vault),
        ws,
        if include_local { " --trust local" } else { "" }
    )
}

pub fn tool_hook_command(exe: &str, vault: &str, include_local: bool) -> String {
    let fwd = |p: &str| p.replace('\\', "/");
    format!("\"{}\" --vault \"{}\" --tool-hook{}", fwd(exe), fwd(vault), if include_local { " --trust local" } else { "" })
}

fn is_ours_session(command: &str) -> bool {
    command.contains("paperrock") && command.contains("--hook")
}

fn is_ours_prompt(command: &str) -> bool {
    command.contains("paperrock") && command.contains("--prompt-hook")
}

fn is_ours_tool(command: &str) -> bool {
    command.contains("paperrock") && command.contains("--tool-hook")
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Status {
    /// "none" | "current" | "outdated" | "error"
    pub hook: String,
    pub prompt_hook: String,
    pub tool_hook: String,
    pub hook_command: Option<String>,
    pub claude_md: bool,
    pub error: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Preview {
    pub settings_path: String,
    pub claude_md_path: String,
    pub command: String,
    pub prompt_command: Option<String>,
    pub tool_command: Option<String>,
    pub snippet: String,
}

pub fn preview_all(claude_dir: &Path, command: &str, prompt_command: Option<String>, tool_command: Option<String>) -> Preview {
    Preview {
        settings_path: claude_dir.join("settings.json").to_string_lossy().to_string(),
        claude_md_path: claude_dir.join("CLAUDE.md").to_string_lossy().to_string(),
        command: command.to_string(),
        prompt_command,
        tool_command,
        snippet: snippet(),
    }
}

pub fn preview(claude_dir: &Path, command: &str) -> Preview {
    preview_all(claude_dir, command, None, None)
}

fn read_settings(path: &Path) -> Result<Value, String> {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(json!({})),
        Err(e) => return Err(e.to_string()),
    };
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    if text.trim().is_empty() {
        return Ok(json!({}));
    }
    match serde_json::from_str::<Value>(text) {
        Ok(v) if v.is_object() => Ok(v),
        _ => Err(format!("{} is not a valid JSON object; fix or remove it first (paperRock left it untouched)", path.display())),
    }
}

/// Keep the file exactly as it was before paperRock first edited it.
fn backup_once(path: &Path, suffix: &str) -> Result<(), String> {
    let bak = PathBuf::from(format!("{}{suffix}", path.display()));
    if path.is_file() && !bak.exists() {
        fs::copy(path, &bak).map_err(|e| format!("could not back up {}: {e}", path.display()))?;
    }
    Ok(())
}

fn write_file(path: &Path, text: &str) -> Result<(), String> {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = PathBuf::from(format!("{}.paperrock-tmp", path.display()));
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn write_settings(path: &Path, v: &Value) -> Result<(), String> {
    write_file(path, &(serde_json::to_string_pretty(v).map_err(|e| e.to_string())? + "\n"))
}

/// Our hook command for a given event, if one is installed.
fn find_event_hook(settings: &Value, event: &str, pred: fn(&str) -> bool) -> Option<String> {
    settings["hooks"][event]
        .as_array()?
        .iter()
        .flat_map(|g| g["hooks"].as_array().cloned().unwrap_or_default())
        .filter_map(|h| h["command"].as_str().map(String::from))
        .find(|c| pred(c))
}

fn has_any_ours(settings: &Value) -> bool {
    find_event_hook(settings, "SessionStart", is_ours_session).is_some()
        || find_event_hook(settings, "UserPromptSubmit", is_ours_prompt).is_some()
        || find_event_hook(settings, "PreToolUse", is_ours_tool).is_some()
}

fn range_of(text: &str, start: &str, end: &str) -> Option<(usize, usize)> {
    let s = text.find(start)?;
    let e = text[s..].find(end)? + s + end.len();
    Some((s, e))
}

fn block_range(text: &str) -> Option<(usize, usize)> {
    range_of(text, START, END)
}

fn hook_state(found: Option<String>, expected: Option<&str>) -> String {
    match found {
        None => "none".into(),
        Some(c) => match expected {
            Some(exp) if c == exp => "current".into(),
            Some(_) => "outdated".into(),
            None => "current".into(),
        },
    }
}

pub fn status_all(claude_dir: &Path, expected_command: &str, expected_prompt: Option<&str>, expected_tool: Option<&str>) -> Status {
    let claude_md = fs::read_to_string(claude_dir.join("CLAUDE.md")).map(|t| block_range(&t).is_some()).unwrap_or(false);
    match read_settings(&claude_dir.join("settings.json")) {
        Err(e) => Status {
            hook: "error".into(),
            prompt_hook: "error".into(),
            tool_hook: "error".into(),
            hook_command: None,
            claude_md,
            error: Some(e),
        },
        Ok(v) => {
            let found_session = find_event_hook(&v, "SessionStart", is_ours_session);
            let found_prompt = find_event_hook(&v, "UserPromptSubmit", is_ours_prompt);
            let found_tool = find_event_hook(&v, "PreToolUse", is_ours_tool);
            Status {
                hook: hook_state(found_session.clone(), Some(expected_command)),
                prompt_hook: hook_state(found_prompt, expected_prompt),
                tool_hook: hook_state(found_tool, expected_tool),
                hook_command: found_session,
                claude_md,
                error: None,
            }
        }
    }
}

pub fn status(claude_dir: &Path, expected_command: &str) -> Status {
    status_all(claude_dir, expected_command, None, None)
}

fn upsert_event_hook(
    hooks: &mut serde_json::Map<String, Value>,
    event: &str,
    matcher: Option<&str>,
    command: &str,
    pred: fn(&str) -> bool,
) -> Result<(), String> {
    let groups = hooks.entry(event).or_insert_with(|| json!([]));
    let groups = groups
        .as_array_mut()
        .ok_or_else(|| format!("settings.json has a `hooks.{event}` entry that is not a list"))?;
    let mut replaced = false;
    for g in groups.iter_mut() {
        if let Some(list) = g.get_mut("hooks").and_then(|h| h.as_array_mut()) {
            let mut matched_here = false;
            for h in list.iter_mut() {
                if h["command"].as_str().is_some_and(pred) {
                    h["type"] = json!("command");
                    h["command"] = json!(command);
                    replaced = true;
                    matched_here = true;
                }
            }
            if matched_here {
                if let Some(m) = matcher {
                    if let Some(obj) = g.as_object_mut() {
                        obj.insert("matcher".into(), json!(m));
                    }
                }
            }
        }
    }
    if !replaced {
        let entry = match matcher {
            Some(m) => json!({"matcher": m, "hooks": [{"type": "command", "command": command}]}),
            None => json!({"hooks": [{"type": "command", "command": command}]}),
        };
        groups.push(entry);
    }
    Ok(())
}

fn prune_event_hook(hooks: &mut serde_json::Map<String, Value>, event: &str, pred: fn(&str) -> bool) -> usize {
    let mut removed = 0;
    if let Some(groups) = hooks.get_mut(event).and_then(|g| g.as_array_mut()) {
        for g in groups.iter_mut() {
            if let Some(list) = g.get_mut("hooks").and_then(|h| h.as_array_mut()) {
                let before = list.len();
                list.retain(|h| !h["command"].as_str().is_some_and(pred));
                removed += before - list.len();
            }
        }
        groups.retain(|g| !(g["hooks"].as_array().is_some_and(|l| l.is_empty())));
        if groups.is_empty() {
            hooks.remove(event);
        }
    }
    removed
}

pub fn install_hook(claude_dir: &Path, command: &str) -> Result<(), String> {
    let path = claude_dir.join("settings.json");
    let mut root = read_settings(&path)?;
    // only a file paperRock has not edited yet is worth backing up (the backup is the user's original)
    let already_ours_settings = has_any_ours(&root);
    let hooks = root.as_object_mut().unwrap().entry("hooks").or_insert_with(|| json!({}));
    let hooks = hooks.as_object_mut().ok_or("settings.json has a `hooks` entry that is not an object")?;
    upsert_event_hook(hooks, "SessionStart", None, command, is_ours_session)?;
    if !already_ours_settings {
        backup_once(&path, ".paperrock-backup")?;
    }
    write_settings(&path, &root)
}

pub fn install_nudge_hooks(claude_dir: &Path, prompt_cmd: &str, tool_cmd: &str) -> Result<(), String> {
    let path = claude_dir.join("settings.json");
    let mut root = read_settings(&path)?;
    let already_ours_settings = has_any_ours(&root);
    let hooks = root.as_object_mut().unwrap().entry("hooks").or_insert_with(|| json!({}));
    let hooks = hooks.as_object_mut().ok_or("settings.json has a `hooks` entry that is not an object")?;
    upsert_event_hook(hooks, "UserPromptSubmit", None, prompt_cmd, is_ours_prompt)?;
    upsert_event_hook(hooks, "PreToolUse", Some("Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell"), tool_cmd, is_ours_tool)?;
    if !already_ours_settings {
        backup_once(&path, ".paperrock-backup")?;
    }
    write_settings(&path, &root)
}

/// Remove only paperRock's real-time nudge hooks (`UserPromptSubmit` and `PreToolUse`).
pub fn remove_nudge_hooks(claude_dir: &Path) -> Result<usize, String> {
    let path = claude_dir.join("settings.json");
    if !path.is_file() {
        return Ok(0);
    }
    let mut root = read_settings(&path)?;
    let mut removed = 0;
    if let Some(hooks) = root.get_mut("hooks").and_then(|h| h.as_object_mut()) {
        removed += prune_event_hook(hooks, "UserPromptSubmit", is_ours_prompt);
        removed += prune_event_hook(hooks, "PreToolUse", is_ours_tool);
    }
    if removed > 0 {
        write_settings(&path, &root)?;
    }
    Ok(removed)
}

/// Remove all paperRock hook entries (`SessionStart`, `UserPromptSubmit`, `PreToolUse`). Returns how many were removed.
pub fn remove_hook(claude_dir: &Path) -> Result<usize, String> {
    let path = claude_dir.join("settings.json");
    if !path.is_file() {
        return Ok(0);
    }
    let mut root = read_settings(&path)?;
    let mut removed = 0;
    if let Some(hooks) = root.get_mut("hooks").and_then(|h| h.as_object_mut()) {
        removed += prune_event_hook(hooks, "SessionStart", is_ours_session);
        removed += prune_event_hook(hooks, "UserPromptSubmit", is_ours_prompt);
        removed += prune_event_hook(hooks, "PreToolUse", is_ours_tool);
    }
    if removed > 0 {
        write_settings(&path, &root)?;
    }
    Ok(removed)
}

/// Add or replace a marked block (`block` includes its own start/end markers) in a markdown file, leaving the rest alone.
/// The file is backed up once, from the user's original.
pub fn put_block(path: &Path, start: &str, end: &str, block: &str) -> Result<(), String> {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    let new = match range_of(&text, start, end) {
        Some((s, e)) => format!("{}{}{}", &text[..s], block.trim_end(), &text[e..]),
        None if text.trim().is_empty() => block.to_string(),
        None => format!("{}

{}", text.trim_end(), block),
    };
    if range_of(&text, start, end).is_none() {
        backup_once(path, ".paperrock-backup")?;
    }
    write_file(path, &new)
}

/// Remove a marked block. Returns whether there was one.
pub fn drop_block(path: &Path, start: &str, end: &str) -> Result<bool, String> {
    let Ok(text) = fs::read_to_string(path) else { return Ok(false) };
    let Some((s, e)) = range_of(&text, start, end) else { return Ok(false) };
    let before = text[..s].trim_end();
    let after = text[e..].trim_start();
    let out = match (before.is_empty(), after.is_empty()) {
        (true, true) => String::new(),
        (true, false) => after.to_string(),
        (false, true) => format!("{before}
"),
        (false, false) => format!("{before}

{after}"),
    };
    write_file(path, &out)?;
    Ok(true)
}

pub fn install_snippet(claude_dir: &Path) -> Result<(), String> {
    put_block(&claude_dir.join("CLAUDE.md"), START, END, &snippet())
}

pub fn remove_snippet(claude_dir: &Path) -> Result<bool, String> {
    drop_block(&claude_dir.join("CLAUDE.md"), START, END)
}


/// Is the paperRock MCP server registered with Claude Code, and does it point at this app's copy and vault?
/// Reads `~/.claude.json` (read-only; nothing from it is kept or returned except the verdict).
/// "none" | "current" | "stale" | "unknown" (the file could not be read as JSON).
pub fn mcp_registration(claude_json: &Path, expected_exe: &str, expected_vault: &str) -> String {
    let text = match fs::read_to_string(claude_json) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return "none".into(),
        Err(_) => return "unknown".into(),
    };
    let Ok(root) = serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')) else { return "unknown".into() };
    let norm = |p: &str| p.replace('\\', "/").trim_end_matches('/').to_lowercase();
    let mut groups: Vec<&Value> = vec![&root["mcpServers"]];
    if let Some(projects) = root["projects"].as_object() {
        groups.extend(projects.values().map(|p| &p["mcpServers"]));
    }
    let (mut found, mut current) = (false, false);
    for servers in groups {
        let Some(map) = servers.as_object() else { continue };
        for def in map.values() {
            let cmd = def["command"].as_str().unwrap_or("");
            if !norm(cmd).contains("paperrock-mcp") {
                continue;
            }
            found = true;
            let args: Vec<&str> = def["args"].as_array().map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
            let vault_arg = args.iter().position(|a| *a == "--vault").and_then(|i| args.get(i + 1)).copied().unwrap_or("");
            if norm(cmd) == norm(expected_exe) && norm(vault_arg) == norm(expected_vault) {
                current = true;
            }
        }
    }
    if current { "current" } else if found { "stale" } else { "none" }.into()
}

/// One `claude` CLI call that the fix would make.
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct McpCmd {
    /// run from this folder (Claude Code keeps "local" registrations per project)
    pub cwd: Option<String>,
    pub args: Vec<String>,
}

impl McpCmd {
    /// How it would look typed in a terminal.
    pub fn display(&self) -> String {
        let q = |a: &String| if a.contains(' ') || a.contains('\\') { format!("\"{a}\"") } else { a.clone() };
        let line = format!("claude {}", self.args.iter().map(q).collect::<Vec<_>>().join(" "));
        match &self.cwd {
            Some(d) => format!("cd {d} ; {line}"),
            None => line,
        }
    }
}

pub const MCP_NAME: &str = "paperrock-memory";

/// The CLI calls that bring Claude Code's registration in line with this app: remove every paperRock memory
/// registration that points at another exe or vault (global, or per project), then register one for all projects.
pub fn mcp_fix_plan(claude_json: &Path, expected_exe: &str, expected_vault: &str, local_client: bool) -> Vec<McpCmd> {
    let norm = |p: &str| p.replace('\\', "/").trim_end_matches('/').to_lowercase();
    let text = fs::read_to_string(claude_json).unwrap_or_default();
    let root: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap_or(json!({}));
    let mut found: Vec<(Option<String>, String, bool)> = vec![]; // (project folder or None for user scope, name, is current)
    let mut scan = |project: Option<String>, servers: &Value| {
        let Some(map) = servers.as_object() else { return };
        for (name, def) in map {
            let cmd = def["command"].as_str().unwrap_or("");
            if !norm(cmd).contains("paperrock-mcp") {
                continue;
            }
            let args: Vec<&str> = def["args"].as_array().map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
            let vault_arg = args.iter().position(|a| *a == "--vault").and_then(|i| args.get(i + 1)).copied().unwrap_or("");
            let current = norm(cmd) == norm(expected_exe) && norm(vault_arg) == norm(expected_vault);
            found.push((project.clone(), name.clone(), current));
        }
    };
    scan(None, &root["mcpServers"]);
    if let Some(projects) = root["projects"].as_object() {
        for (path, p) in projects {
            scan(Some(path.clone()), &p["mcpServers"]);
        }
    }
    let mut plan: Vec<McpCmd> = found
        .iter()
        .filter(|(_, _, current)| !current)
        .map(|(project, name, _)| McpCmd {
            cwd: project.clone(),
            args: ["mcp", "remove", name, "-s", if project.is_some() { "local" } else { "user" }].iter().map(|s| s.to_string()).collect(),
        })
        .collect();
    let user_current = found.iter().any(|(project, _, current)| project.is_none() && *current);
    if !user_current {
        let mut args: Vec<String> = ["mcp", "add", MCP_NAME, "-s", "user", "--", expected_exe, "--vault", expected_vault].iter().map(|s| s.to_string()).collect();
        if local_client {
            args.extend(["--trust".to_string(), "local".to_string()]);
        }
        plan.push(McpCmd { cwd: None, args });
    }
    plan
}

#[cfg(windows)]
fn no_window(cmd: &mut std::process::Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
}
#[cfg(not(windows))]
fn no_window(_: &mut std::process::Command) {}

/// Run the plan with the real `claude` CLI. Removals that fail are reported but do not stop the run;
/// a failed registration does. Returns one line per step.
pub fn run_mcp_plan(plan: &[McpCmd]) -> Result<Vec<String>, String> {
    let mut report = vec![];
    for step in plan {
        let is_add = step.args.get(1).map(|a| a == "add").unwrap_or(false);
        if let Some(dir) = &step.cwd {
            if !Path::new(dir).is_dir() {
                report.push(format!("skipped (folder no longer exists): {}", step.display()));
                continue;
            }
        }
        let mut cmd = std::process::Command::new("claude");
        cmd.args(&step.args);
        if let Some(dir) = &step.cwd {
            cmd.current_dir(dir);
        }
        no_window(&mut cmd);
        let out = cmd.output().map_err(|e| format!("could not run the `claude` command ({e}). Is Claude Code installed and on your PATH? You can run the commands yourself instead."))?;
        let said = String::from_utf8_lossy(if out.status.success() { &out.stdout } else { &out.stderr }).trim().to_string();
        if out.status.success() {
            report.push(format!("done: {}", step.display()));
        } else if is_add {
            return Err(format!("`{}` failed: {said}", step.display()));
        } else {
            report.push(format!("could not remove (continuing): {} - {said}", step.display()));
        }
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("paperrock-cs-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    const CMD: &str = "\"C:/App/paperrock-mcp.exe\" --vault \"C:/mem\" --hook";

    #[test]
    fn command_uses_forward_slashes_and_optional_trust() {
        assert_eq!(hook_command(r"C:\App\paperrock-mcp.exe", r"C:\mem", false), CMD);
        assert!(hook_command("a", "b", true).ends_with("--hook --trust local"));
    }

    #[test]
    fn installs_into_a_missing_settings_file_and_is_idempotent() {
        let d = dir("fresh");
        assert_eq!(status(&d, CMD).hook, "none");
        install_hook(&d, CMD).unwrap();
        install_hook(&d, CMD).unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("settings.json")).unwrap()).unwrap();
        assert_eq!(v["hooks"]["SessionStart"].as_array().unwrap().len(), 1);
        assert_eq!(v["hooks"]["SessionStart"][0]["hooks"][0]["command"], CMD);
        assert_eq!(status(&d, CMD).hook, "current");
        assert_eq!(status(&d, "other").hook, "outdated");
        assert!(!d.join("settings.json.paperrock-backup").exists(), "nothing to back up for a new file");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn preserves_other_settings_order_and_hooks_and_backs_up_the_original_once() {
        let d = dir("keep");
        let original = "{\n  \"theme\": \"dark\",\n  \"permissions\": {\"allow\": [\"Bash(ls)\"]},\n  \"hooks\": {\n    \"PreToolUse\": [{\"matcher\": \"Bash\", \"hooks\": [{\"type\": \"command\", \"command\": \"echo hi\"}]}],\n    \"SessionStart\": [{\"hooks\": [{\"type\": \"command\", \"command\": \"echo mine\"}]}]\n  },\n  \"model\": \"x\"\n}\n";
        fs::write(d.join("settings.json"), original).unwrap();
        install_hook(&d, CMD).unwrap();
        let text = fs::read_to_string(d.join("settings.json")).unwrap();
        let parsed = serde_json::from_str::<Value>(&text).unwrap();
        let keys: Vec<&str> = parsed.as_object().unwrap().keys().map(|k| k.as_str()).collect();
        assert_eq!(keys, ["theme", "permissions", "hooks", "model"], "key order is preserved");
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["hooks"]["PreToolUse"][0]["hooks"][0]["command"], "echo hi");
        assert_eq!(v["hooks"]["SessionStart"].as_array().unwrap().len(), 2);
        assert_eq!(v["hooks"]["SessionStart"][0]["hooks"][0]["command"], "echo mine");
        assert_eq!(fs::read_to_string(d.join("settings.json.paperrock-backup")).unwrap(), original);

        // a later edit does not overwrite the first backup
        install_hook(&d, "\"C:/New/paperrock-mcp.exe\" --vault \"C:/mem\" --hook").unwrap();
        assert_eq!(fs::read_to_string(d.join("settings.json.paperrock-backup")).unwrap(), original);
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("settings.json")).unwrap()).unwrap();
        assert_eq!(v["hooks"]["SessionStart"].as_array().unwrap().len(), 2, "updated in place, not duplicated");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn removal_only_takes_paperrocks_entry() {
        let d = dir("rm");
        fs::write(d.join("settings.json"), "{\"hooks\":{\"SessionStart\":[{\"hooks\":[{\"type\":\"command\",\"command\":\"echo mine\"}]}]}}").unwrap();
        install_hook(&d, CMD).unwrap();
        assert_eq!(remove_hook(&d).unwrap(), 1);
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("settings.json")).unwrap()).unwrap();
        assert_eq!(v["hooks"]["SessionStart"].as_array().unwrap().len(), 1);
        assert_eq!(v["hooks"]["SessionStart"][0]["hooks"][0]["command"], "echo mine");
        assert_eq!(remove_hook(&d).unwrap(), 0);
        assert_eq!(status(&d, CMD).hook, "none");

        // when ours was the only hook, no empty shells are left behind
        let d2 = dir("rm2");
        install_hook(&d2, CMD).unwrap();
        remove_hook(&d2).unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(d2.join("settings.json")).unwrap()).unwrap();
        assert!(v["hooks"].get("SessionStart").is_none());
        assert_eq!(remove_hook(&dir("rm3")).unwrap(), 0);
        let _ = fs::remove_dir_all(&d);
        let _ = fs::remove_dir_all(&d2);
    }

    #[test]
    fn a_broken_settings_file_is_never_touched() {
        let d = dir("bad");
        fs::write(d.join("settings.json"), "{ not json").unwrap();
        assert!(install_hook(&d, CMD).unwrap_err().contains("not a valid JSON"));
        assert!(remove_hook(&d).is_err());
        assert_eq!(fs::read_to_string(d.join("settings.json")).unwrap(), "{ not json");
        assert_eq!(status(&d, CMD).hook, "error");
        assert!(!d.join("settings.json.paperrock-backup").exists());
        fs::write(d.join("settings.json"), "[1,2]").unwrap();
        assert!(install_hook(&d, CMD).is_err());
        fs::write(d.join("settings.json"), "{\"hooks\": {\"SessionStart\": \"nope\"}}").unwrap();
        assert!(install_hook(&d, CMD).unwrap_err().contains("not a list"));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn handles_a_utf8_bom_and_an_empty_file() {
        let d = dir("bom");
        fs::write(d.join("settings.json"), "\u{feff}{\"a\":1}").unwrap();
        install_hook(&d, CMD).unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("settings.json")).unwrap()).unwrap();
        assert_eq!(v["a"], 1);
        fs::write(d.join("settings.json"), "  \n").unwrap();
        install_hook(&d, CMD).unwrap();
        assert_eq!(status(&d, CMD).hook, "current");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn claude_md_block_is_added_updated_and_removed_without_touching_the_rest() {
        let d = dir("md");
        assert!(!status(&d, CMD).claude_md);
        install_snippet(&d).unwrap();
        assert!(fs::read_to_string(d.join("CLAUDE.md")).unwrap().starts_with(START));
        remove_snippet(&d).unwrap();
        assert_eq!(fs::read_to_string(d.join("CLAUDE.md")).unwrap(), "");

        let mine = "# My rules\n\nBe brief.\n";
        fs::write(d.join("CLAUDE.md"), mine).unwrap();
        install_snippet(&d).unwrap();
        install_snippet(&d).unwrap();
        let t = fs::read_to_string(d.join("CLAUDE.md")).unwrap();
        assert!(t.starts_with(mine.trim_end()) && t.matches(START).count() == 1 && status(&d, CMD).claude_md);
        assert_eq!(fs::read_to_string(d.join("CLAUDE.md.paperrock-backup")).unwrap(), mine);

        // text after the block survives too
        fs::write(d.join("CLAUDE.md"), format!("top\n\n{}\nbottom\n", snippet())).unwrap();
        assert!(remove_snippet(&d).unwrap());
        assert_eq!(fs::read_to_string(d.join("CLAUDE.md")).unwrap(), "top\n\nbottom\n");
        assert!(!remove_snippet(&d).unwrap());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn preview_names_the_files_and_exact_additions() {
        let p = preview(Path::new("C:/u/.claude"), CMD);
        assert!(p.settings_path.ends_with("settings.json") && p.claude_md_path.ends_with("CLAUDE.md"));
        assert_eq!(p.command, CMD);
        assert!(p.snippet.contains("memory_remember") && p.snippet.contains("Never save secrets"));
        assert!(p.snippet.contains("offer once to run `save-lessons`") && p.snippet.contains("Do not nag"));
    }

    #[test]
    fn detects_whether_claude_code_has_the_current_server_registered() {
        let d = dir("mcpreg");
        let f = d.join(".claude.json");
        let (exe, vault) = (r"C:\App\paperrock-mcp.exe", r"C:\Users\me\mem");
        assert_eq!(mcp_registration(&f, exe, vault), "none", "no file: Claude Code has nothing registered");
        fs::write(&f, "{ nope").unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "unknown");

        fs::write(&f, r#"{"mcpServers":{"other":{"command":"node","args":["x.js"]}},"projects":{}}"#).unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "none");

        // registered globally, with slashes and case written differently
        fs::write(&f, r#"{"mcpServers":{"paperrock-memory":{"type":"stdio","command":"c:/app/PAPERROCK-MCP.exe","args":["--vault","C:/Users/me/mem/"]}}}"#).unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "current");

        // registered under a project instead of globally, and under any name
        fs::write(&f, r#"{"projects":{"C:/work":{"mcpServers":{"mem":{"command":"C:/App/paperrock-mcp.exe","args":["--vault","C:/Users/me/mem","--trust","local"]}}}}}"#).unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "current");

        // a different copy of the exe, or a different vault, is stale
        fs::write(&f, r#"{"mcpServers":{"paperrock-memory":{"command":"C:/Old/paperrock-mcp.exe","args":["--vault","C:/Users/me/mem"]}}}"#).unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "stale");
        fs::write(&f, r#"{"mcpServers":{"paperrock-memory":{"command":"C:/App/paperrock-mcp.exe","args":["--vault","C:/Elsewhere"]}}}"#).unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "stale");
        fs::write(&f, r#"{"mcpServers":{"paperrock-memory":{"command":"C:/App/paperrock-mcp.exe","args":[]}}}"#).unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "stale", "a server with no vault argument is not the memory server");

        // one current registration among stale ones is enough
        fs::write(&f, r#"{"mcpServers":{"a":{"command":"C:/Old/paperrock-mcp.exe","args":["--vault","C:/x"]},"b":{"command":"C:/App/paperrock-mcp.exe","args":["--vault","C:/Users/me/mem"]}}}"#).unwrap();
        assert_eq!(mcp_registration(&f, exe, vault), "current");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn the_fix_plan_removes_stale_registrations_per_project_and_adds_one_for_all_projects() {
        let d = dir("fixplan");
        let f = d.join(".claude.json");
        let (exe, vault) = (r"C:\App\paperrock-mcp.exe", r"C:\Users\me\mem");
        let args = |p: &McpCmd| p.args.join(" ");

        // nothing registered: just add (user scope = every project)
        let plan = mcp_fix_plan(&f, exe, vault, false);
        assert_eq!(plan.len(), 1);
        assert_eq!(args(&plan[0]), format!("mcp add paperrock-memory -s user -- {exe} --vault {vault}"));
        assert!(plan[0].cwd.is_none());

        // the real-world case: two projects registered against an old exe
        fs::write(&f, r#"{"projects":{"C:/Prj/newdoc":{"mcpServers":{"paperrock-memory":{"command":"C:\\Old\\paperrock-mcp.exe","args":["--vault","C:\\Users\\me\\mem"]}}},"C:/Prj/paperRock":{"mcpServers":{"paperrock-memory":{"command":"C:\\Old\\paperrock-mcp.exe","args":["--vault","C:\\Users\\me\\mem"]}}},"C:/other":{"mcpServers":{"unrelated":{"command":"node","args":[]}}}}}"#).unwrap();
        let plan = mcp_fix_plan(&f, exe, vault, false);
        assert_eq!(plan.len(), 3, "two removals and one add; the unrelated server is left alone");
        assert_eq!(plan[0].cwd.as_deref(), Some("C:/Prj/newdoc"));
        assert_eq!(args(&plan[0]), "mcp remove paperrock-memory -s local");
        assert_eq!(plan[1].cwd.as_deref(), Some("C:/Prj/paperRock"));
        assert!(args(&plan[2]).starts_with("mcp add paperrock-memory -s user"));

        // a stale global registration is removed at user scope first
        fs::write(&f, r#"{"mcpServers":{"mem":{"command":"C:/Old/paperrock-mcp.exe","args":["--vault","C:/x"]}}}"#).unwrap();
        let plan = mcp_fix_plan(&f, exe, vault, true);
        assert_eq!(args(&plan[0]), "mcp remove mem -s user");
        assert!(args(&plan[1]).ends_with("--trust local"));

        // already correct globally: nothing to do
        fs::write(&f, r#"{"mcpServers":{"paperrock-memory":{"command":"C:/App/paperrock-mcp.exe","args":["--vault","C:/Users/me/mem"]}}}"#).unwrap();
        assert!(mcp_fix_plan(&f, exe, vault, false).is_empty());

        // correct only for one project: keep it, and still add the global one
        fs::write(&f, r#"{"projects":{"C:/p":{"mcpServers":{"paperrock-memory":{"command":"C:/App/paperrock-mcp.exe","args":["--vault","C:/Users/me/mem"]}}}}}"#).unwrap();
        let plan = mcp_fix_plan(&f, exe, vault, false);
        assert_eq!(plan.len(), 1);
        assert!(args(&plan[0]).starts_with("mcp add"));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn plan_steps_read_like_the_terminal_command_and_a_missing_cli_is_explained() {
        let c = McpCmd { cwd: Some("C:/Prj/app".into()), args: vec!["mcp".into(), "add".into(), "x".into(), "--".into(), r"C:\Program Files\a.exe".into()] };
        assert_eq!(c.display(), "cd C:/Prj/app ; claude mcp add x -- \"C:\\Program Files\\a.exe\"");
        assert_eq!(McpCmd { cwd: None, args: vec!["mcp".into(), "list".into()] }.display(), "claude mcp list");
        // a folder that no longer exists is skipped rather than failing the whole run
        let gone = McpCmd { cwd: Some("C:/definitely/not/here".into()), args: vec!["mcp".into(), "remove".into(), "x".into(), "-s".into(), "local".into()] };
        let report = run_mcp_plan(&[gone]).unwrap();
        assert!(report[0].starts_with("skipped (folder no longer exists)"));
    }

    #[test]
    fn nudge_hooks_install_update_and_remove_without_touching_existing_pretooluse_hooks() {
        let d = dir("nudgehooks");
        let original = r#"{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"echo check"}]}]}}"#;
        fs::write(d.join("settings.json"), original).unwrap();

        let p_cmd = prompt_hook_command("C:\\App\\paperrock-mcp.exe", "C:\\Mem", Some("C:\\WS"), true);
        let t_cmd = tool_hook_command("C:\\App\\paperrock-mcp.exe", "C:\\Mem", true);
        assert!(p_cmd.contains("--prompt-hook") && p_cmd.contains("--workspace \"C:/WS\"") && p_cmd.contains("--trust local"));
        assert!(t_cmd.contains("--tool-hook") && t_cmd.contains("--trust local"));

        install_hook(&d, CMD).unwrap();
        install_nudge_hooks(&d, &p_cmd, &t_cmd).unwrap();
        let st = status_all(&d, CMD, Some(&p_cmd), Some(&t_cmd));
        assert_eq!((st.hook.as_str(), st.prompt_hook.as_str(), st.tool_hook.as_str()), ("current", "current", "current"));

        // existing user PreToolUse hook is untouched
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("settings.json")).unwrap()).unwrap();
        assert_eq!(v["hooks"]["PreToolUse"].as_array().unwrap().len(), 2);
        assert_eq!(v["hooks"]["PreToolUse"][0]["hooks"][0]["command"], "echo check");

        // remove_nudge_hooks leaves SessionStart and user's PreToolUse untouched
        assert_eq!(remove_nudge_hooks(&d).unwrap(), 2);
        let st2 = status_all(&d, CMD, Some(&p_cmd), Some(&t_cmd));
        assert_eq!((st2.hook.as_str(), st2.prompt_hook.as_str(), st2.tool_hook.as_str()), ("current", "none", "none"));
        let v2: Value = serde_json::from_str(&fs::read_to_string(d.join("settings.json")).unwrap()).unwrap();
        assert_eq!(v2["hooks"]["PreToolUse"].as_array().unwrap().len(), 1);
        assert!(v2["hooks"].get("UserPromptSubmit").is_none());

        // install_nudge_hooks again, then remove_hook clears all paperRock hooks
        install_nudge_hooks(&d, &p_cmd, &t_cmd).unwrap();
        assert_eq!(remove_hook(&d).unwrap(), 3);
        let v3: Value = serde_json::from_str(&fs::read_to_string(d.join("settings.json")).unwrap()).unwrap();
        assert_eq!(v3["hooks"]["PreToolUse"].as_array().unwrap().len(), 1);
        assert!(v3["hooks"].get("SessionStart").is_none());
        let _ = fs::remove_dir_all(&d);
    }
}
