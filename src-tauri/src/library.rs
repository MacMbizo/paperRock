//! The agent/skill library: notes inside collections whose `_schema.yaml` declares `exportKind: agents|skills`.
//! The MCP server serves these on demand, so one workspace can feed any number of projects and tools.

use serde_yaml::{Mapping, Value};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    /// "agents" or "skills"
    pub kind: String,
    pub name: String,
    pub description: String,
    pub tools: Vec<String>,
    pub model: String,
    pub body: String,
    /// workspace-relative path of the source note
    pub path: String,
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
            out.push(Item {
                kind: kind.clone(),
                name,
                description,
                tools: list_of(&fm, "tools"),
                model: str_of(&fm, "model"),
                body: body.trim().to_string(),
                path: crate::rel_string(root, &p),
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
    let mut seen = std::collections::HashSet::new();
    all.retain(|i| seen.insert((i.kind.clone(), i.name.clone())));
    all.sort_by(|a, b| (a.kind.as_str(), a.name.as_str()).cmp(&(b.kind.as_str(), b.name.as_str())));
    all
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
        let skill = Item { kind: "skills".into(), name: "pdf".into(), description: "PDFs".into(), tools: vec![], model: String::new(), body: "Steps".into(), path: "p".into() };
        let t = instructions(&skill, Some("  merge two files "));
        assert!(t.starts_with("Follow the skill \"pdf\"") && t.contains("When to use: PDFs") && t.ends_with("Task: merge two files"));
        assert!(!instructions(&skill, Some("  ")).contains("Task:"));
        let agent = Item { kind: "agents".into(), tools: vec!["Read".into()], model: "opus".into(), ..skill };
        let t = instructions(&agent, None);
        assert!(t.starts_with("Act as the agent \"pdf\"") && t.contains("Preferred tools: Read") && t.contains("Suggested model: opus"));
    }
}
