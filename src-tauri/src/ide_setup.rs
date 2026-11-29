//! Universal Multi-IDE MCP Setup Hub: inspect, preview, install, and remove the `paperrock-memory`
//! MCP server registration across Claude Code, Antigravity, Gemini CLI, Cursor, Windsurf, VS Code, and Codex.
//!
//! All writes are conservative: existing files are backed up once (`<file>.paperrock-backup`), unparseable
//! JSON configs are left untouched with a clear error, unrelated servers/keys are preserved, and writes are atomic.

use crate::claude_setup;
use serde::Serialize;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

pub const SERVER_NAME: &str = "paperrock-memory";
const TOML_START: &str = "# paperrock-memory:start";
const TOML_END: &str = "# paperrock-memory:end";

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct IdeClientStatus {
    pub id: String,
    pub name: String,
    pub config_path: String,
    pub detected: bool,
    /// "current" | "stale" | "none" | "error"
    pub status: String,
    pub can_install: bool,
    pub snippet: String,
    pub error: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Format {
    JsonServers(&'static str),
    VsCodeStdio,
    CodexToml,
    ClaudeCli,
}

struct ClientDef {
    id: &'static str,
    name: &'static str,
    format: Format,
}

const CLIENTS: &[ClientDef] = &[
    ClientDef { id: "antigravity", name: "Antigravity", format: Format::JsonServers("mcpServers") },
    ClientDef { id: "gemini-cli", name: "Gemini CLI", format: Format::JsonServers("mcpServers") },
    ClientDef { id: "cursor", name: "Cursor", format: Format::JsonServers("mcpServers") },
    ClientDef { id: "windsurf", name: "Windsurf", format: Format::JsonServers("mcpServers") },
    ClientDef { id: "vscode", name: "VS Code", format: Format::VsCodeStdio },
    ClientDef { id: "trae", name: "Trae AI", format: Format::JsonServers("mcpServers") },
    ClientDef { id: "codex", name: "OpenAI Codex CLI", format: Format::CodexToml },
    ClientDef { id: "claude-code", name: "Claude Code", format: Format::ClaudeCli },
];

fn roaming_config_base(home: &Path, appdata: Option<&Path>) -> PathBuf {
    if cfg!(windows) {
        appdata
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Roaming"))
    } else if cfg!(target_os = "macos") {
        home.join("Library").join("Application Support")
    } else {
        home.join(".config")
    }
}

fn fwd(s: &str) -> String {
    s.replace('\\', "/").trim_end_matches('/').to_string()
}

fn norm(s: &str) -> String {
    fwd(s).to_lowercase()
}

fn server_args(vault: &str, local_client: bool) -> Vec<String> {
    let mut args = vec!["--vault".to_string(), fwd(vault)];
    if local_client {
        args.push("--trust".to_string());
        args.push("local".to_string());
    }
    args
}

fn client_paths(home: &Path, appdata: Option<&Path>, id: &str) -> (PathBuf, bool) {
    match id {
        "antigravity" => {
            let p = home.join(".gemini").join("antigravity").join("mcp_config.json");
            let det = p.is_file() || home.join(".gemini").join("antigravity").is_dir();
            (p, det)
        }
        "gemini-cli" => {
            let p = home.join(".gemini").join("settings.json");
            let det = p.is_file() || home.join(".gemini").is_dir();
            (p, det)
        }
        "cursor" => {
            let p = home.join(".cursor").join("mcp.json");
            let det = p.is_file() || home.join(".cursor").is_dir();
            (p, det)
        }
        "windsurf" => {
            let p = home.join(".codeium").join("windsurf").join("mcp_config.json");
            let det = p.is_file() || home.join(".codeium").join("windsurf").is_dir();
            (p, det)
        }
        "vscode" => {
            let user_dir = roaming_config_base(home, appdata).join("Code").join("User");
            let p = user_dir.join("mcp.json");
            let det = p.is_file() || user_dir.is_dir();
            (p, det)
        }
        "trae" => {
            let user_dir = roaming_config_base(home, appdata).join("Trae").join("User");
            let p = user_dir.join("mcp.json");
            let det = p.is_file() || user_dir.is_dir() || home.join(".trae").is_dir();
            (p, det)
        }
        "codex" => {
            let p = home.join(".codex").join("config.toml");
            let det = p.is_file() || home.join(".codex").is_dir();
            (p, det)
        }
        "claude-code" => {
            let p = home.join(".claude.json");
            let det = p.is_file() || home.join(".claude").is_dir();
            (p, det)
        }
        _ => (home.join(format!(".{id}.json")), false),
    }
}

fn snippet_for(format: Format, exe: &str, vault: &str, local_client: bool) -> String {
    let exe_fwd = fwd(exe);
    let args = server_args(vault, local_client);
    match format {
        Format::JsonServers(key) => serde_json::to_string_pretty(&json!({
            key: {
                SERVER_NAME: {
                    "command": exe_fwd,
                    "args": args,
                }
            }
        }))
        .unwrap_or_default(),
        Format::ClaudeCli => serde_json::to_string_pretty(&json!({
            "mcpServers": {
                SERVER_NAME: {
                    "command": exe_fwd,
                    "args": args,
                }
            }
        }))
        .unwrap_or_default(),
        Format::VsCodeStdio => serde_json::to_string_pretty(&json!({
            "servers": {
                SERVER_NAME: {
                    "type": "stdio",
                    "command": exe_fwd,
                    "args": args,
                }
            }
        }))
        .unwrap_or_default(),
        Format::CodexToml => {
            let args_toml = args
                .iter()
                .map(|a| format!("\"{}\"", a.replace('"', "\\\"")))
                .collect::<Vec<_>>()
                .join(", ");
            format!(
                "{TOML_START}\n[mcp_servers.{SERVER_NAME}]\ncommand = \"{}\"\nargs = [{args_toml}]\n{TOML_END}\n",
                exe_fwd.replace('"', "\\\"")
            )
        }
    }
}

fn read_json_object(path: &Path) -> Result<Value, String> {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(json!({})),
        Err(e) => return Err(e.to_string()),
    };
    let clean = text.strip_prefix('\u{feff}').unwrap_or(&text);
    if clean.trim().is_empty() {
        return Ok(json!({}));
    }
    match serde_json::from_str::<Value>(clean) {
        Ok(v) if v.is_object() => Ok(v),
        _ => Err(format!(
            "{} is not a valid JSON object; fix it first (paperRock left it untouched)",
            path.display()
        )),
    }
}

fn backup_once(path: &Path) -> Result<(), String> {
    let bak = PathBuf::from(format!("{}.paperrock-backup", path.display()));
    if path.is_file() && !bak.exists() {
        fs::copy(path, &bak).map_err(|e| format!("could not back up {}: {e}", path.display()))?;
    }
    Ok(())
}

fn write_atomic_text(path: &Path, text: &str) -> Result<(), String> {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = PathBuf::from(format!("{}.paperrock-tmp", path.display()));
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn entry_matches(def: &Value, expected_exe: &str, expected_vault: &str) -> (bool, bool) {
    let cmd = def["command"].as_str().unwrap_or("");
    if !norm(cmd).contains("paperrock-mcp") {
        return (false, false);
    }
    let args: Vec<&str> = def["args"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
        .unwrap_or_default();
    let vault_arg = args
        .iter()
        .position(|a| *a == "--vault")
        .and_then(|i| args.get(i + 1))
        .copied()
        .unwrap_or("");
    let current = norm(cmd) == norm(expected_exe) && norm(vault_arg) == norm(expected_vault);
    (true, current)
}

fn json_status(path: &Path, container_key: &str, expected_exe: &str, expected_vault: &str) -> (String, Option<String>) {
    if !path.is_file() {
        return ("none".into(), None);
    }
    let root = match read_json_object(path) {
        Ok(v) => v,
        Err(e) => return ("error".into(), Some(e)),
    };
    let Some(map) = root.get(container_key).and_then(|v| v.as_object()) else {
        return ("none".into(), None);
    };
    let (mut found, mut current) = (false, false);
    for (k, def) in map {
        if k == SERVER_NAME || norm(def["command"].as_str().unwrap_or("")).contains("paperrock-mcp") {
            let (f, c) = entry_matches(def, expected_exe, expected_vault);
            if f {
                found = true;
                if c {
                    current = true;
                }
            } else if k == SERVER_NAME {
                found = true;
            }
        }
    }
    let st = if current {
        "current"
    } else if found {
        "stale"
    } else {
        "none"
    };
    (st.into(), None)
}

fn codex_status(path: &Path, expected_exe: &str, expected_vault: &str) -> (String, Option<String>) {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return ("none".into(), None),
        Err(e) => return ("error".into(), Some(e.to_string())),
    };
    let has_server = text.contains(&format!("[mcp_servers.{SERVER_NAME}]")) || text.contains("paperrock-mcp");
    if !has_server {
        return ("none".into(), None);
    }
    let matches_exe = norm(&text).contains(&norm(expected_exe));
    let matches_vault = norm(&text).contains(&norm(expected_vault));
    if matches_exe && matches_vault {
        ("current".into(), None)
    } else {
        ("stale".into(), None)
    }
}

fn inspect_client(
    def: &ClientDef,
    home: &Path,
    appdata: Option<&Path>,
    expected_exe: &str,
    expected_vault: &str,
    local_client: bool,
) -> IdeClientStatus {
    let (path, detected) = client_paths(home, appdata, def.id);
    let (status, error) = match def.format {
        Format::JsonServers(k) => json_status(&path, k, expected_exe, expected_vault),
        Format::VsCodeStdio => json_status(&path, "servers", expected_exe, expected_vault),
        Format::CodexToml => codex_status(&path, expected_exe, expected_vault),
        Format::ClaudeCli => {
            let s = claude_setup::mcp_registration(&path, expected_exe, expected_vault);
            let err = if s == "unknown" {
                Some(format!("Could not parse {} as JSON", path.display()))
            } else {
                None
            };
            (if s == "unknown" { "error".into() } else { s }, err)
        }
    };
    IdeClientStatus {
        id: def.id.to_string(),
        name: def.name.to_string(),
        config_path: path.to_string_lossy().to_string(),
        detected,
        status,
        can_install: def.format != Format::ClaudeCli,
        snippet: snippet_for(def.format, expected_exe, expected_vault, local_client),
        error,
    }
}

pub fn status_all(
    home: &Path,
    appdata: Option<&Path>,
    expected_exe: &str,
    expected_vault: &str,
    local_client: bool,
) -> Vec<IdeClientStatus> {
    CLIENTS
        .iter()
        .map(|c| inspect_client(c, home, appdata, expected_exe, expected_vault, local_client))
        .collect()
}

pub fn install_client(
    home: &Path,
    appdata: Option<&Path>,
    client_id: &str,
    exe: &str,
    vault: &str,
    local_client: bool,
) -> Result<IdeClientStatus, String> {
    let def = CLIENTS
        .iter()
        .find(|c| c.id == client_id)
        .ok_or_else(|| format!("unknown IDE/agent \"{client_id}\""))?;
    if def.format == Format::ClaudeCli {
        return Err("Use the Claude Code connection controls above to manage ~/.claude.json via the claude CLI.".into());
    }
    let (path, _) = client_paths(home, appdata, def.id);
    match def.format {
        Format::JsonServers(container_key) => {
            let mut root = read_json_object(&path)?;
            backup_once(&path)?;
            let obj = root.as_object_mut().ok_or("config root is not an object")?;
            let container = obj.entry(container_key).or_insert_with(|| json!({}));
            let map = container
                .as_object_mut()
                .ok_or_else(|| format!("`{container_key}` in {} is not a JSON object", path.display()))?;
            map.insert(
                SERVER_NAME.to_string(),
                json!({ "command": fwd(exe), "args": server_args(vault, local_client) }),
            );
            let out = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())? + "\n";
            write_atomic_text(&path, &out)?;
        }
        Format::VsCodeStdio => {
            let mut root = read_json_object(&path)?;
            backup_once(&path)?;
            let obj = root.as_object_mut().ok_or("config root is not an object")?;
            let container = obj.entry("servers").or_insert_with(|| json!({}));
            let map = container
                .as_object_mut()
                .ok_or_else(|| format!("`servers` in {} is not a JSON object", path.display()))?;
            map.insert(
                SERVER_NAME.to_string(),
                json!({ "type": "stdio", "command": fwd(exe), "args": server_args(vault, local_client) }),
            );
            let out = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())? + "\n";
            write_atomic_text(&path, &out)?;
        }
        Format::CodexToml => {
            let block = snippet_for(Format::CodexToml, exe, vault, local_client);
            claude_setup::put_block(&path, TOML_START, TOML_END, &block)?;
        }
        Format::ClaudeCli => unreachable!(),
    }
    Ok(inspect_client(def, home, appdata, exe, vault, local_client))
}

pub fn remove_client(
    home: &Path,
    appdata: Option<&Path>,
    client_id: &str,
    exe: &str,
    vault: &str,
    local_client: bool,
) -> Result<IdeClientStatus, String> {
    let def = CLIENTS
        .iter()
        .find(|c| c.id == client_id)
        .ok_or_else(|| format!("unknown IDE/agent \"{client_id}\""))?;
    if def.format == Format::ClaudeCli {
        return Err("Use the Claude Code connection controls above to manage ~/.claude.json.".into());
    }
    let (path, _) = client_paths(home, appdata, def.id);
    if path.is_file() {
        match def.format {
            Format::JsonServers(_) | Format::VsCodeStdio => {
                let container_key = match def.format {
                    Format::JsonServers(k) => k,
                    Format::VsCodeStdio => "servers",
                    _ => unreachable!(),
                };
                let mut root = read_json_object(&path)?;
                if let Some(map) = root.get_mut(container_key).and_then(|v| v.as_object_mut()) {
                    let had = map.remove(SERVER_NAME).is_some();
                    if had {
                        backup_once(&path)?;
                        let out = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())? + "\n";
                        write_atomic_text(&path, &out)?;
                    }
                }
            }
            Format::CodexToml => {
                let _ = claude_setup::drop_block(&path, TOML_START, TOML_END)?;
            }
            _ => {}
        }
    }
    Ok(inspect_client(def, home, appdata, exe, vault, local_client))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("paperrock-ide-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn installs_updates_and_removes_json_vscode_and_codex_safely() {
        let root = tmp("hub");
        let home = root.join("home");
        let appdata = root.join("appdata");
        fs::create_dir_all(home.join(".cursor")).unwrap();
        fs::create_dir_all(&appdata).unwrap();

        // Preserve existing Cursor config + create one-time backup
        let cursor_cfg = home.join(".cursor/mcp.json");
        fs::write(&cursor_cfg, r#"{"mcpServers":{"other":{"command":"foo"}}}"#).unwrap();

        let exe = r"C:\Apps\paperrock-mcp.exe";
        let vault = r"C:\Users\Me\paperRock-memory";

        let st = install_client(&home, Some(&appdata), "cursor", exe, vault, false).unwrap();
        assert_eq!(st.status, "current");
        assert!(home.join(".cursor/mcp.json.paperrock-backup").is_file());
        let saved: Value = serde_json::from_str(&fs::read_to_string(&cursor_cfg).unwrap()).unwrap();
        assert_eq!(saved["mcpServers"]["other"]["command"], "foo");
        assert_eq!(saved["mcpServers"][SERVER_NAME]["command"], "C:/Apps/paperrock-mcp.exe");

        // Stale vault triggers "stale", reinstalling updates it to "current"
        let all_stale = status_all(&home, Some(&appdata), exe, r"C:\Users\Me\other-vault", false);
        assert_eq!(all_stale.iter().find(|c| c.id == "cursor").unwrap().status, "stale");
        let updated = install_client(&home, Some(&appdata), "cursor", exe, r"C:\Users\Me\other-vault", false).unwrap();
        assert_eq!(updated.status, "current");

        // Removing leaves unrelated servers intact
        let removed = remove_client(&home, Some(&appdata), "cursor", exe, r"C:\Users\Me\other-vault", false).unwrap();
        assert_eq!(removed.status, "none");
        let after_rm: Value = serde_json::from_str(&fs::read_to_string(&cursor_cfg).unwrap()).unwrap();
        assert_eq!(after_rm["mcpServers"]["other"]["command"], "foo");
        assert!(after_rm["mcpServers"].get(SERVER_NAME).is_none());

        // VS Code uses "servers" and "type": "stdio"
        let vs = install_client(&home, Some(&appdata), "vscode", exe, vault, true).unwrap();
        assert_eq!(vs.status, "current");
        let vs_json: Value = serde_json::from_str(&fs::read_to_string(&vs.config_path).unwrap()).unwrap();
        assert_eq!(vs_json["servers"][SERVER_NAME]["type"], "stdio");
        assert_eq!(vs_json["servers"][SERVER_NAME]["args"], json!(["--vault", "C:/Users/Me/paperRock-memory", "--trust", "local"]));

        // Trae AI uses "mcpServers" under Roaming/Trae/User/mcp.json (preserve unrelated fields/servers)
        let trae_cfg = appdata.join("Trae/User/mcp.json");
        fs::create_dir_all(trae_cfg.parent().unwrap()).unwrap();
        fs::write(&trae_cfg, r#"{"mcpServers":{"existing":{"command":"npx","fromGalleryId":"1"}}}"#).unwrap();
        let tr = install_client(&home, Some(&appdata), "trae", exe, vault, false).unwrap();
        assert_eq!(tr.status, "current");
        let tr_json: Value = serde_json::from_str(&fs::read_to_string(&trae_cfg).unwrap()).unwrap();
        assert_eq!(tr_json["mcpServers"]["existing"]["fromGalleryId"], "1");
        assert_eq!(tr_json["mcpServers"][SERVER_NAME]["command"], "C:/Apps/paperrock-mcp.exe");
        let tr_rm = remove_client(&home, Some(&appdata), "trae", exe, vault, false).unwrap();
        assert_eq!(tr_rm.status, "none");
        let tr_after: Value = serde_json::from_str(&fs::read_to_string(&trae_cfg).unwrap()).unwrap();
        assert!(tr_after["mcpServers"].get(SERVER_NAME).is_none());
        assert_eq!(tr_after["mcpServers"]["existing"]["command"], "npx");

        // Codex TOML marked block preserves existing user config
        let codex_cfg = home.join(".codex/config.toml");
        fs::create_dir_all(codex_cfg.parent().unwrap()).unwrap();
        fs::write(&codex_cfg, "model = \"o3\"\n").unwrap();
        let cx = install_client(&home, Some(&appdata), "codex", exe, vault, false).unwrap();
        assert_eq!(cx.status, "current");
        let cx_text = fs::read_to_string(&codex_cfg).unwrap();
        assert!(cx_text.contains("model = \"o3\"") && cx_text.contains("[mcp_servers.paperrock-memory]"));
        let cx_rm = remove_client(&home, Some(&appdata), "codex", exe, vault, false).unwrap();
        assert_eq!(cx_rm.status, "none");
        assert!(fs::read_to_string(&codex_cfg).unwrap().contains("model = \"o3\""));

        // Corrupt JSON is never touched and reports "error"
        fs::create_dir_all(home.join(".gemini")).unwrap();
        fs::write(home.join(".gemini/settings.json"), "{broken json").unwrap();
        let gem = status_all(&home, Some(&appdata), exe, vault, false)
            .into_iter()
            .find(|c| c.id == "gemini-cli")
            .unwrap();
        assert_eq!(gem.status, "error");
        assert!(install_client(&home, Some(&appdata), "gemini-cli", exe, vault, false).is_err());
        assert_eq!(fs::read_to_string(home.join(".gemini/settings.json")).unwrap(), "{broken json");

        let _ = fs::remove_dir_all(&root);
    }
}
