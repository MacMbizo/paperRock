//! The agent/skill library: notes inside collections whose `_schema.yaml` declares `exportKind: agents|skills`.
//! The MCP server serves these on demand, so one workspace can feed any number of projects and tools.

use serde_yaml::{Mapping, Value};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Item {
    /// "agents" or "skills"
    pub kind: String,
    pub name: String,
    pub description: String,
    pub tools: Vec<String>,
    pub model: String,
    pub body: String,
    /// workspace- or vault-relative path of the source note
    pub path: String,
    /// "vault" or "workspace"
    pub source: String,
    pub tags: Vec<String>,
    pub updated: String,
    pub origin: String,
}

/// Split `---\nyaml\n---\nbody`. Malformed or missing frontmatter yields an empty mapping and the whole text as body.
pub fn split_frontmatter(text: &str) -> (Mapping, String) {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = match text.strip_prefix("---\r\n").or_else(|| text.strip_prefix("---\n")) {
        Some(r) => r,
        None => return (Mapping::new(), text.to_string()),
    };
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end_matches(['\r', '\n']) == "---" {
            let yaml = &rest[..offset];
            let body = &rest[offset + line.len()..];
            return match serde_yaml::from_str::<Value>(yaml) {
                Ok(Value::Mapping(m)) => (m, body.to_string()),
                _ => (Mapping::new(), text.to_string()),
            };
        }
        offset += line.len();
    }
    (Mapping::new(), text.to_string())
}

fn str_of(m: &Mapping, key: &str) -> String {
    match m.get(key) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn list_of(m: &Mapping, key: &str) -> Vec<String> {
    match m.get(key) {
        Some(Value::Sequence(s)) => s.iter().filter_map(|v| v.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
        Some(Value::String(s)) => s.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
        _ => vec![],
    }
}

fn valid_name(name: &str) -> bool {
    crate::claude::valid_name(name)
}

/// The `exportKind` declared by a collection folder, if any.
fn export_kind(dir: &Path) -> Option<String> {
    let text = fs::read_to_string(dir.join("_schema.yaml")).ok()?;
    match serde_yaml::from_str::<Value>(&text).ok()? {
        Value::Mapping(m) => match str_of(&m, "exportKind").as_str() {
            k @ ("agents" | "skills") => Some(k.to_string()),
            _ => None,
        },
        _ => None,
    }
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<Item>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    if let Some(kind) = export_kind(dir) {
        for e in &entries {
            let p = e.path();
            if !p.is_file() || p.extension().and_then(|x| x.to_str()) != Some("md") {
                continue;
            }
            let (fm, body) = split_frontmatter(&fs::read_to_string(&p).unwrap_or_default());
            let (name, description) = (str_of(&fm, "name"), str_of(&fm, "description"));
            // same rules as the export to ~/.claude: only complete, valid entries are part of the library
            if !valid_name(&name) || description.is_empty() {
                continue;
            }
            let origin = {
                let o = str_of(&fm, "origin");
                if o.is_empty() { str_of(&fm, "source_repo") } else { o }
            };
            out.push(Item {
                kind: kind.clone(),
                name,
                description,
                tools: list_of(&fm, "tools"),
                model: str_of(&fm, "model"),
                body: body.trim().to_string(),
                path: crate::rel_string(root, &p),
                source: "workspace".into(),
                tags: list_of(&fm, "tags"),
                updated: str_of(&fm, "updated"),
                origin,
            });
        }
    }
    for e in entries {
        let name = e.file_name().to_string_lossy().to_string();
        if e.path().is_dir() && !name.starts_with('.') && name != "node_modules" {
            walk(root, &e.path(), out);
        }
    }
}

/// All valid agents and skills in the workspace. If two share a kind and name, the first (by path order) wins.
pub fn scan(root: &Path) -> Vec<Item> {
    let mut all = vec![];
    walk(root, root, &mut all);
    dedup_sort(all)
}

fn dedup_sort(mut all: Vec<Item>) -> Vec<Item> {
    let mut seen = std::collections::HashSet::new();
    all.retain(|i| seen.insert((i.kind.clone(), i.name.clone())));
    all.sort_by(|a, b| (a.kind.as_str(), a.name.as_str()).cmp(&(b.kind.as_str(), b.name.as_str())));
    all
}

fn parse_vault_entry(vault: &Path, kind: &str, file_path: &Path, fallback_name: &str) -> Option<Item> {
    let text = fs::read_to_string(file_path).ok()?;
    let (fm, body) = split_frontmatter(&text);
    let raw_name = str_of(&fm, "name");
    let name = if raw_name.is_empty() { fallback_name.to_string() } else { raw_name };
    let description = str_of(&fm, "description");
    if !valid_name(&name) || description.is_empty() {
        return None;
    }
    let origin = {
        let o = str_of(&fm, "origin");
        if o.is_empty() { str_of(&fm, "source_repo") } else { o }
    };
    Some(Item {
        kind: kind.to_string(),
        name,
        description,
        tools: list_of(&fm, "tools"),
        model: str_of(&fm, "model"),
        body: body.trim().to_string(),
        path: crate::rel_string(vault, file_path),
        source: "vault".into(),
        tags: list_of(&fm, "tags"),
        updated: str_of(&fm, "updated"),
        origin,
    })
}

/// All valid agents and skills stored inside the central memory vault (`<vault>/skills/...` and `<vault>/agents/...`).
/// Supports both `<kind>/<slug>/SKILL.md` (or `AGENT.md`) package folders and flat `<kind>/<slug>.md` files.
pub fn scan_vault(vault: &Path) -> Vec<Item> {
    let mut all = vec![];
    for (kind, pkg_file) in [("skills", "SKILL.md"), ("agents", "AGENT.md")] {
        let dir = vault.join(kind);
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        let mut entries: Vec<_> = rd.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        // Package directories take precedence over flat files with the same slug if both exist.
        for e in &entries {
            let p = e.path();
            if !p.is_dir() {
                continue;
            }
            let slug = e.file_name().to_string_lossy().to_string();
            if slug.starts_with('.') {
                continue;
            }
            let pkg = p.join(pkg_file);
            if pkg.is_file() {
                if let Some(item) = parse_vault_entry(vault, kind, &pkg, &slug) {
                    all.push(item);
                }
            }
        }
        for e in &entries {
            let p = e.path();
            if !p.is_file() || p.extension().and_then(|x| x.to_str()) != Some("md") {
                continue;
            }
            let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else { continue };
            if stem.starts_with('_') {
                continue;
            }
            if let Some(item) = parse_vault_entry(vault, kind, &p, stem) {
                all.push(item);
            }
        }
    }
    dedup_sort(all)
}

/// Combined library from vault and optional notes workspace. Vault entries win over workspace entries on `(kind, name)`.
pub fn scan_combined(vault: Option<&Path>, workspace: Option<&Path>) -> Vec<Item> {
    let mut all = vec![];
    if let Some(v) = vault {
        all.extend(scan_vault(v));
    }
    if let Some(ws) = workspace {
        all.extend(scan(ws));
    }
    dedup_sort(all)
}

fn write_atomic_md(path: &Path, content: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("md.tmp");
    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// Save or update a skill (`<vault>/skills/<name>/SKILL.md`) or agent (`<vault>/agents/<name>.md`) in the central vault.
pub fn save_vault_item(
    vault: &Path,
    kind: &str,
    name: &str,
    description: &str,
    body: &str,
    tools: &[String],
    model: &str,
    tags: &[String],
    origin: &str,
) -> Result<Item, String> {
    if !vault.is_dir() {
        return Err("the memory vault does not exist".into());
    }
    if kind != "skills" && kind != "agents" {
        return Err("kind must be 'skills' or 'agents'".into());
    }
    let name = name.trim();
    if !valid_name(name) {
        return Err("name must be lowercase letters, digits, or dashes (e.g. my-skill)".into());
    }
    let desc = description.trim();
    if desc.is_empty() || desc.chars().count() > 300 {
        return Err("description is required and must be at most 300 characters".into());
    }
    let clean_body = body.trim();
    if clean_body.is_empty() || clean_body.chars().count() > 20_000 {
        return Err("instructions body is required and must be at most 20000 characters".into());
    }
    if crate::memory::looks_secret(&format!("{name}\n{desc}\n{clean_body}")) {
        return Err("this looks like it contains a credential or secret; skills and agents must never hold secrets".into());
    }

    let updated = crate::memory::today();
    let clean_tools: Vec<String> = tools.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect();
    let clean_tags: Vec<String> = tags.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).take(12).collect();
    let clean_model = model.trim().to_string();
    let clean_origin = if origin.trim().is_empty() { "user".to_string() } else { origin.trim().to_string() };

    let mut fm = Mapping::new();
    fm.insert(Value::String("name".into()), Value::String(name.to_string()));
    fm.insert(Value::String("description".into()), Value::String(desc.to_string()));
    if !clean_tools.is_empty() {
        fm.insert(Value::String("tools".into()), Value::Sequence(clean_tools.iter().cloned().map(Value::String).collect()));
    }
    if !clean_model.is_empty() {
        fm.insert(Value::String("model".into()), Value::String(clean_model.clone()));
    }
    if !clean_tags.is_empty() {
        fm.insert(Value::String("tags".into()), Value::Sequence(clean_tags.iter().cloned().map(Value::String).collect()));
    }
    fm.insert(Value::String("origin".into()), Value::String(clean_origin.clone()));
    fm.insert(Value::String("updated".into()), Value::String(updated.clone()));
    let yaml = serde_yaml::to_string(&Value::Mapping(fm)).map_err(|e| e.to_string())?;
    let content = format!("---\n{yaml}---\n\n{clean_body}\n");

    let target = if kind == "skills" {
        vault.join("skills").join(name).join("SKILL.md")
    } else {
        vault.join("agents").join(format!("{name}.md"))
    };
    write_atomic_md(&target, &content)?;
    if kind == "skills" {
        let flat = vault.join("skills").join(format!("{name}.md"));
        if flat.is_file() {
            let _ = fs::remove_file(flat);
        }
    }
    if vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: save {kind}/{name}"));
    }

    Ok(Item {
        kind: kind.to_string(),
        name: name.to_string(),
        description: desc.to_string(),
        tools: clean_tools,
        model: clean_model,
        body: clean_body.to_string(),
        path: crate::rel_string(vault, &target),
        source: "vault".into(),
        tags: clean_tags,
        updated,
        origin: clean_origin,
    })
}

/// Move a vault skill or agent into `<vault>/_trash/` (recoverable via filesystem or git).
pub fn delete_vault_item(vault: &Path, kind: &str, name: &str) -> Result<(), String> {
    if kind != "skills" && kind != "agents" {
        return Err("kind must be 'skills' or 'agents'".into());
    }
    let name = name.trim();
    if !valid_name(name) {
        return Err("invalid library item name".into());
    }
    let folder = vault.join(kind).join(name);
    let flat = vault.join(kind).join(format!("{name}.md"));
    let src = if folder.is_dir() {
        folder
    } else if flat.is_file() {
        flat
    } else {
        return Err(format!("no vault {kind} named \"{name}\""));
    };

    let trash_dir = vault.join("_trash");
    fs::create_dir_all(&trash_dir).map_err(|e| e.to_string())?;
    let base = format!("library-{kind}-{name}-{}", crate::memory::today());
    let mut dest = trash_dir.join(&base);
    let mut n = 2;
    while dest.exists() {
        dest = trash_dir.join(format!("{base}-{n}"));
        n += 1;
    }
    fs::rename(&src, &dest).map_err(|e| e.to_string())?;
    if vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: remove {kind}/{name}"));
    }
    Ok(())
}

pub fn find<'a>(items: &'a [Item], kind: &str, name: &str) -> Option<&'a Item> {
    items.iter().find(|i| i.kind == kind && i.name == name)
}

/// Text an agent should follow to apply a skill or adopt an agent role.
pub fn instructions(item: &Item, task: Option<&str>) -> String {
    let mut s = if item.kind == "skills" {
        format!("Follow the skill \"{}\".\nWhen to use: {}\n\n{}", item.name, item.description, item.body)
    } else {
        let mut head = format!("Act as the agent \"{}\": {}", item.name, item.description);
        if !item.tools.is_empty() {
            head.push_str(&format!("\nPreferred tools: {}", item.tools.join(", ")));
        }
        if !item.model.is_empty() && item.model != "inherit" {
            head.push_str(&format!("\nSuggested model: {}", item.model));
        }
        format!("{head}\n\n{}", item.body)
    };
    if let Some(t) = task.map(str::trim).filter(|t| !t.is_empty()) {
        s.push_str(&format!("\n\nTask: {t}"));
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("paperrock-lib-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn splits_frontmatter_in_all_the_shapes_we_write() {
        let (m, b) = split_frontmatter("---\nname: a\ndescription: \"x: y\"\n---\n\nBody\n");
        assert_eq!(str_of(&m, "description"), "x: y");
        assert_eq!(b, "\nBody\n");
        let (m, b) = split_frontmatter("---\r\nname: a\r\n---\r\nBody");
        assert_eq!(str_of(&m, "name"), "a");
        assert_eq!(b, "Body");
        let (m, b) = split_frontmatter("no frontmatter");
        assert!(m.is_empty() && b == "no frontmatter");
        let bad = "---\n: : [\n---\nBody";
        let (m, b) = split_frontmatter(bad);
        assert!(m.is_empty() && b == bad, "malformed yaml keeps the whole text");
        let unclosed = "---\nname: a\nBody";
        assert_eq!(split_frontmatter(unclosed).1, unclosed);
    }

    #[test]
    fn scans_only_declared_collections_and_valid_entries() {
        let d = tmp("scan");
        fs::create_dir_all(d.join("lib").join("agents")).unwrap();
        fs::create_dir_all(d.join("lib").join("skills")).unwrap();
        fs::create_dir_all(d.join("plain")).unwrap();
        fs::write(d.join("lib/agents/_schema.yaml"), "name: Agents\nexportKind: agents\nfields: []\n").unwrap();
        fs::write(d.join("lib/skills/_schema.yaml"), "name: Skills\nexportKind: skills\nfields: []\n").unwrap();
        fs::write(d.join("plain/_schema.yaml"), "name: Tasks\nfields: []\n").unwrap();
        fs::write(d.join("lib/agents/rev.md"), "---\nname: reviewer\ndescription: Reviews code\ntools:\n  - Read\n  - Grep\nmodel: sonnet\n---\nYou review.\n").unwrap();
        fs::write(d.join("lib/agents/bad.md"), "---\nname: Bad Name\ndescription: x\n---\nx").unwrap();
        fs::write(d.join("lib/agents/nodesc.md"), "---\nname: nodesc\n---\nx").unwrap();
        fs::write(d.join("lib/skills/pdf.md"), "---\nname: pdf\ndescription: Work with PDFs\ntools: A, B\n---\n# PDF\n").unwrap();
        fs::write(d.join("plain/t.md"), "---\nname: task\ndescription: not exported\n---\n").unwrap();

        let items = scan(&d);
        let names: Vec<_> = items.iter().map(|i| format!("{}:{}", i.kind, i.name)).collect();
        assert_eq!(names, ["agents:reviewer", "skills:pdf"]);
        let a = find(&items, "agents", "reviewer").unwrap();
        assert_eq!((a.tools.clone(), a.model.as_str(), a.body.as_str(), a.path.as_str()), (vec!["Read".to_string(), "Grep".to_string()], "sonnet", "You review.", "lib/agents/rev.md"));
        assert_eq!(find(&items, "skills", "pdf").unwrap().tools, ["A", "B"]);
        assert!(find(&items, "skills", "reviewer").is_none());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn duplicate_names_resolve_deterministically() {
        let d = tmp("dup");
        fs::create_dir_all(d.join("a")).unwrap();
        fs::create_dir_all(d.join("b")).unwrap();
        for x in ["a", "b"] {
            fs::write(d.join(x).join("_schema.yaml"), "exportKind: skills\nfields: []\n").unwrap();
            fs::write(d.join(x).join("s.md"), format!("---\nname: same\ndescription: from {x}\n---\n{x}")).unwrap();
        }
        let items = scan(&d);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].description, "from a");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn instructions_differ_by_kind_and_append_the_task() {
        let skill = Item {
            kind: "skills".into(),
            name: "pdf".into(),
            description: "PDFs".into(),
            tools: vec![],
            model: String::new(),
            body: "Steps".into(),
            path: "p".into(),
            source: "workspace".into(),
            tags: vec![],
            updated: String::new(),
            origin: String::new(),
        };
        let t = instructions(&skill, Some("  merge two files "));
        assert!(t.starts_with("Follow the skill \"pdf\"") && t.contains("When to use: PDFs") && t.ends_with("Task: merge two files"));
        assert!(!instructions(&skill, Some("  ")).contains("Task:"));
        let agent = Item { kind: "agents".into(), tools: vec!["Read".into()], model: "opus".into(), ..skill };
        let t = instructions(&agent, None);
        assert!(t.starts_with("Act as the agent \"pdf\"") && t.contains("Preferred tools: Read") && t.contains("Suggested model: opus"));
    }

    #[test]
    fn vault_library_supports_skill_folders_precedence_and_crud() {
        let root = tmp("vault-lib");
        let v = root.join("vault");
        let ws = root.join("ws");
        fs::create_dir_all(&v).unwrap();
        fs::create_dir_all(ws.join("Skills")).unwrap();
        fs::write(ws.join("Skills/_schema.yaml"), "exportKind: skills\nfields: []\n").unwrap();
        fs::write(ws.join("Skills/pwa.md"), "---\nname: pwa\ndescription: Workspace PWA\n---\nWorkspace body").unwrap();
        fs::write(ws.join("Skills/ws-only.md"), "---\nname: ws-only\ndescription: Only workspace\n---\nWS body").unwrap();

        // Package skill folder in vault + flat agent in vault
        let saved = save_vault_item(
            &v,
            "skills",
            "pwa",
            "Vault PWA craft",
            "Always ship offline fallback.",
            &[],
            "",
            &["pwa".into(), "mobile".into()],
            "user",
        )
        .unwrap();
        assert_eq!(saved.path, "skills/pwa/SKILL.md");
        assert_eq!(saved.source, "vault");

        fs::create_dir_all(v.join("agents")).unwrap();
        fs::write(v.join("agents/reviewer.md"), "---\nname: reviewer\ndescription: Vault reviewer\ntools: [Read]\nmodel: pro\n---\nCheck edge cases.").unwrap();

        let vs = scan_vault(&v);
        assert_eq!(vs.len(), 2);
        assert_eq!(find(&vs, "skills", "pwa").unwrap().tags, ["pwa", "mobile"]);

        // Vault overrides workspace entry of same kind + name
        let combined = scan_combined(Some(&v), Some(&ws));
        let pwa = find(&combined, "skills", "pwa").unwrap();
        assert_eq!(pwa.source, "vault");
        assert_eq!(pwa.description, "Vault PWA craft");
        assert_eq!(find(&combined, "skills", "ws-only").unwrap().source, "workspace");

        // Secret guard rejects credentials
        assert!(save_vault_item(&v, "skills", "bad", "Desc", "sk-1234567890abcdefghijkl", &[], "", &[], "user").is_err());

        // Delete moves to _trash/
        delete_vault_item(&v, "skills", "pwa").unwrap();
        assert!(!v.join("skills/pwa").exists());
        assert!(fs::read_dir(v.join("_trash")).unwrap().next().is_some());

        let _ = fs::remove_dir_all(&root);
    }
}
