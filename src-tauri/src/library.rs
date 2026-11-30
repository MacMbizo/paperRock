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
    pub source_repo: String,
    pub source_commit: String,
    pub category: String,
    pub pinned: bool,
    pub synthesized: bool,
    pub created: String,
    pub revision: u32,
    /// Slash commands only: the `argument-hint` shown by Claude Code (e.g. "[path]").
    pub argument_hint: String,
    /// Imported items: [`fingerprint`] of the upstream text when it was last imported. Lets a rescan tell
    /// "changed upstream" from "edited by you". Empty for items not imported (or imported before this existed).
    pub source_hash: String,
}

/// Content fingerprint of a library entry (description + instructions), insensitive to whitespace layout.
pub fn fingerprint(description: &str, body: &str) -> String {
    crate::claude::hash(&format!("{}\u{1f}{}", squash(description), squash(body)))
}

/// Fingerprint of the instructions only: finds the same entry stored under another name.
pub fn body_fingerprint(body: &str) -> String {
    crate::claude::hash(&squash(body))
}

fn squash(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Library item kinds: skills (`SKILL.md` packages), agents (role definitions) and slash commands.
pub const KINDS: [&str; 3] = ["skills", "agents", "commands"];

pub fn is_kind(kind: &str) -> bool {
    KINDS.contains(&kind)
}

/// "skill" / "agent" / "command": used in memory links (`skill:<name>`), prompt names and labels.
pub fn singular(kind: &str) -> &str {
    match kind {
        "skills" => "skill",
        "agents" => "agent",
        "commands" => "command",
        other => other.trim_end_matches('s'),
    }
}

const KIND_ERROR: &str = "kind must be 'skills', 'agents' or 'commands'";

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

fn bool_of(m: &Mapping, key: &str) -> bool {
    match m.get(key) {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => matches!(s.trim().to_lowercase().as_str(), "true" | "yes" | "1"),
        _ => false,
    }
}

fn u32_of(m: &Mapping, key: &str) -> u32 {
    match m.get(key) {
        Some(Value::Number(n)) => n.as_u64().and_then(|v| u32::try_from(v).ok()).unwrap_or(1).max(1),
        Some(Value::String(s)) => s.trim().parse::<u32>().unwrap_or(1).max(1),
        _ => 1,
    }
}

/// Deterministic topic classifier when no explicit category is set in frontmatter.
pub fn infer_category(name: &str, description: &str, tags: &[String]) -> String {
    let rules: &[(&str, &[&str])] = &[
        (
            "UI & Design",
            &[
                "ui", "ux", "css", "tailwind", "design", "figma", "a11y", "accessibility", "wcag", "frontend",
                "react", "vue", "angular", "svelte", "mobile", "pwa", "hig", "brand", "banner", "slides",
                "typography", "theme", "animation", "layout",
            ],
        ),
        (
            "AI & Agents",
            &[
                "agent", "llm", "mcp", "prompt", "rag", "ai-", "embedding", "model", "claude", "gemini",
                "antigravity", "orchestration", "eval", "langchain", "openai", "ollama",
            ],
        ),
        (
            "Backend & APIs",
            &[
                "api", "backend", "graphql", "rest", "sql", "postgres", "sqlite", "database", "auth", "oauth",
                "billing", "stripe", "microservice", "webhook", "server", "rust", "golang", "python", "node",
                "endpoint", "grpc",
            ],
        ),
        (
            "Architecture & Review",
            &[
                "architect", "c4-", "adr", "decision", "review", "refactor", "performance", "optimization",
                "pattern", "clean-code", "legacy", "monorepo", "migration",
            ],
        ),
        (
            "Testing & QA",
            &[
                "test", "qa", "e2e", "playwright", "cypress", "bats", "mock", "tdd", "jest", "vitest",
                "benchmark", "assertion", "coverage",
            ],
        ),
        (
            "Security & Compliance",
            &[
                "security", "audit", "compliance", "gdpr", "iso", "soc2", "fda", "hipaa", "risk", "threat",
                "attack", "binary", "reversing", "pentest", "crypto", "vulnerability", "privacy", "qms",
                "regulatory", "dsgvo", "isms",
            ],
        ),
        (
            "DevOps & Cloud",
            &[
                "devops", "docker", "kubernetes", "k8s", "ci", "cd", "github-actions", "terraform", "aws",
                "gcp", "azure", "bash", "shell", "bazel", "airflow", "deploy", "infra", "observability",
                "monitoring", "linux", "helm",
            ],
        ),
        (
            "Data & Research",
            &[
                "research", "data", "analytics", "ml", "pandas", "spark", "litreview", "patent", "grant",
                "syllabus", "notebooklm", "backtesting", "finance", "clinical", "dossier",
            ],
        ),
        (
            "Product & Marketing",
            &[
                "marketing", "seo", "aeo", "ad-", "creative", "copywriting", "growth", "ab-test", "conversion",
                "pricing", "sales", "agile", "product", "app-store", "business-analyst", "funnel", "launch",
            ],
        ),
    ];

    let name_l = name.to_lowercase();
    let desc_l = description.to_lowercase();
    let tags_l = tags.iter().map(|t| t.to_lowercase()).collect::<Vec<_>>().join(" ");

    let has_kw = |haystack: &str, kw: &str| -> bool {
        if kw.ends_with('-') || kw.len() >= 4 {
            haystack.contains(kw)
        } else {
            haystack.split(|c: char| !c.is_alphanumeric()).any(|w| w == kw)
        }
    };

    let mut best_cat = "General";
    let mut best_score = 0usize;
    for (cat, kws) in rules {
        let mut score = 0usize;
        for kw in *kws {
            if has_kw(&name_l, kw) {
                score += 3;
            }
            if has_kw(&tags_l, kw) {
                score += 3;
            }
            if has_kw(&desc_l, kw) {
                score += 1;
            }
        }
        if score > best_score {
            best_score = score;
            best_cat = cat;
        }
    }
    if best_score >= 2 { best_cat.to_string() } else { "General".into() }
}

fn valid_name(name: &str) -> bool {
    crate::claude::valid_name(name)
}

/// The `exportKind` declared by a collection folder, if any.
fn export_kind(dir: &Path) -> Option<String> {
    let text = fs::read_to_string(dir.join("_schema.yaml")).ok()?;
    match serde_yaml::from_str::<Value>(&text).ok()? {
        Value::Mapping(m) => match str_of(&m, "exportKind").as_str() {
            k @ ("agents" | "skills" | "commands") => Some(k.to_string()),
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
            let tags = list_of(&fm, "tags");
            let category = {
                let c = str_of(&fm, "category");
                if c.is_empty() { infer_category(&name, &description, &tags) } else { c }
            };
            let synthesized = origin.eq_ignore_ascii_case("synthesized");
            let created = str_of(&fm, "created");
            let revision = u32_of(&fm, "revision");
            out.push(Item {
                kind: kind.clone(),
                name,
                description,
                tools: list_of(&fm, "tools"),
                model: str_of(&fm, "model"),
                body: body.trim().to_string(),
                path: crate::rel_string(root, &p),
                source: "workspace".into(),
                tags,
                updated: str_of(&fm, "updated"),
                origin,
                source_repo: str_of(&fm, "source_repo"),
                source_commit: str_of(&fm, "source_commit"),
                category,
                pinned: bool_of(&fm, "pinned"),
                synthesized,
                created,
                revision,
                argument_hint: str_of(&fm, "argument-hint"),
                source_hash: str_of(&fm, "source_hash"),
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

fn parse_vault_entry(vault: &Path, kind: &str, file_path: &Path, fallback_name: &str, in_synth_dir: bool) -> Option<Item> {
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
        if o.is_empty() {
            if in_synth_dir { "synthesized".into() } else { str_of(&fm, "source_repo") }
        } else {
            o
        }
    };
    let synthesized = in_synth_dir || origin.eq_ignore_ascii_case("synthesized");
    let updated = str_of(&fm, "updated");
    let created = {
        let c = str_of(&fm, "created");
        if c.is_empty() { updated.clone() } else { c }
    };
    let tags = list_of(&fm, "tags");
    let category = {
        let c = str_of(&fm, "category");
        if c.is_empty() { infer_category(&name, &description, &tags) } else { c }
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
        tags,
        updated,
        origin,
        source_repo: str_of(&fm, "source_repo"),
        source_commit: str_of(&fm, "source_commit"),
        category,
        pinned: bool_of(&fm, "pinned"),
        synthesized,
        created,
        revision: u32_of(&fm, "revision"),
        argument_hint: str_of(&fm, "argument-hint"),
                source_hash: str_of(&fm, "source_hash"),
    })
}

/// All valid agents, skills and commands stored inside the central memory vault (`<vault>/skills/...`, `<vault>/agents/...`, `<vault>/commands/...`).
/// Supports `<vault>/skills/synthesized/<slug>/SKILL.md`, `<kind>/<slug>/SKILL.md` (or `AGENT.md` / `COMMAND.md`), and flat `<kind>/<slug>.md`.
pub fn scan_vault(vault: &Path) -> Vec<Item> {
    let mut all = vec![];
    for (kind, pkg_file) in [("skills", "SKILL.md"), ("agents", "AGENT.md"), ("commands", "COMMAND.md")] {
        let dir = vault.join(kind);
        // Synthesized skills live in `<vault>/skills/synthesized/<slug>/SKILL.md` and take priority on slug collision.
        if kind == "skills" {
            let synth_dir = dir.join("synthesized");
            if let Ok(srd) = fs::read_dir(&synth_dir) {
                let mut sentries: Vec<_> = srd.flatten().collect();
                sentries.sort_by_key(|e| e.file_name());
                for e in sentries {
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
                        if let Some(item) = parse_vault_entry(vault, kind, &pkg, &slug, true) {
                            all.push(item);
                        }
                    }
                }
            }
        }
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
            if slug.starts_with('.') || (kind == "skills" && slug == "synthesized") {
                continue;
            }
            let pkg = p.join(pkg_file);
            if pkg.is_file() {
                if let Some(item) = parse_vault_entry(vault, kind, &pkg, &slug, false) {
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
            if let Some(item) = parse_vault_entry(vault, kind, &p, stem, false) {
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
#[cfg(test)]
#[allow(clippy::too_many_arguments)]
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
    save_vault_item_with_source(vault, kind, name, description, body, tools, model, tags, origin, "", "", "", false)
}

/// Save or update a vault skill or agent while optionally recording provenance, category, and pin state.
#[cfg(test)]
#[allow(clippy::too_many_arguments)]
pub fn save_vault_item_with_source(
    vault: &Path,
    kind: &str,
    name: &str,
    description: &str,
    body: &str,
    tools: &[String],
    model: &str,
    tags: &[String],
    origin: &str,
    source_repo: &str,
    source_commit: &str,
    category: &str,
    pinned: bool,
) -> Result<Item, String> {
    save_vault_item_full(vault, kind, name, description, body, tools, model, tags, origin, source_repo, source_commit, category, pinned, None)
}

/// [`save_vault_item_with_source`] that can also set a command's `argument-hint` (`None` keeps the current one).
#[allow(clippy::too_many_arguments)]
pub fn save_vault_item_full(
    vault: &Path,
    kind: &str,
    name: &str,
    description: &str,
    body: &str,
    tools: &[String],
    model: &str,
    tags: &[String],
    origin: &str,
    source_repo: &str,
    source_commit: &str,
    category: &str,
    pinned: bool,
    argument_hint: Option<&str>,
) -> Result<Item, String> {
    let item = write_vault_item_ext(
        vault,
        kind,
        name,
        description,
        body,
        tools,
        model,
        tags,
        origin,
        source_repo,
        source_commit,
        category,
        pinned,
        argument_hint,
    )?;
    if vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: save {kind}/{}", item.name));
    }
    Ok(item)
}

/// Write a vault skill or agent without creating a per-item git commit (used by batch import + single-item save).
/// A command's existing `argument-hint` is kept.
#[allow(clippy::too_many_arguments)]
pub(crate) fn write_vault_item_no_snapshot(
    vault: &Path,
    kind: &str,
    name: &str,
    description: &str,
    body: &str,
    tools: &[String],
    model: &str,
    tags: &[String],
    origin: &str,
    source_repo: &str,
    source_commit: &str,
    category: &str,
    pinned: bool,
) -> Result<Item, String> {
    write_vault_item_ext(vault, kind, name, description, body, tools, model, tags, origin, source_repo, source_commit, category, pinned, None)
}

/// Like [`write_vault_item_no_snapshot`], and sets a command's `argument-hint` when `argument_hint` is `Some`.
#[allow(clippy::too_many_arguments)]
pub(crate) fn write_vault_item_ext(
    vault: &Path,
    kind: &str,
    name: &str,
    description: &str,
    body: &str,
    tools: &[String],
    model: &str,
    tags: &[String],
    origin: &str,
    source_repo: &str,
    source_commit: &str,
    category: &str,
    pinned: bool,
    argument_hint: Option<&str>,
) -> Result<Item, String> {
    if !vault.is_dir() {
        return Err("the memory vault does not exist".into());
    }
    if !is_kind(kind) {
        return Err(KIND_ERROR.into());
    }
    let name = name.trim();
    if !valid_name(name) {
        return Err("name must be lowercase letters, digits, or dashes (e.g. my-skill)".into());
    }
    if kind == "skills" && name == "synthesized" {
        return Err("\"synthesized\" is a reserved folder name".into());
    }
    let desc = description.trim();
    if desc.is_empty() || desc.chars().count() > 300 {
        return Err("description is required and must be at most 300 characters".into());
    }
    let clean_body = body.trim();
    if clean_body.is_empty() || clean_body.chars().count() > 100_000 {
        return Err("instructions body is required and must be at most 100000 characters".into());
    }
    if crate::memory::looks_secret(&format!("{name}\n{desc}\n{clean_body}")) {
        return Err("this looks like it contains a credential or secret; skills and agents must never hold secrets".into());
    }

    let existing = scan_vault(vault)
        .into_iter()
        .find(|i| i.kind == kind && i.name == name);
    let updated = crate::memory::today();
    let created = existing
        .as_ref()
        .map(|e| e.created.clone())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| updated.clone());
    let revision = match &existing {
        Some(e) if desc != e.description || clean_body != e.body => e.revision.max(1) + 1,
        Some(e) => e.revision.max(1),
        None => 1,
    };
    let clean_tools: Vec<String> = tools.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect();
    let clean_tags: Vec<String> = tags.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).take(12).collect();
    let clean_model = model.trim().to_string();
    let clean_origin = if origin.trim().is_empty() { "user".to_string() } else { origin.trim().to_string() };
    let clean_repo = source_repo.trim().chars().take(300).collect::<String>();
    let clean_commit = source_commit.trim().chars().take(64).collect::<String>();
    let clean_cat = category.trim().chars().take(60).collect::<String>();
    let is_synth = kind == "skills" && clean_origin.eq_ignore_ascii_case("synthesized");
    let clean_hint: String = if kind == "commands" {
        match argument_hint {
            Some(h) => h.trim().chars().take(120).collect(),
            None => existing.as_ref().map(|e| e.argument_hint.clone()).unwrap_or_default(),
        }
    } else {
        String::new()
    };

    let mut fm = Mapping::new();
    fm.insert(Value::String("name".into()), Value::String(name.to_string()));
    fm.insert(Value::String("description".into()), Value::String(desc.to_string()));
    if !clean_hint.is_empty() {
        fm.insert(Value::String("argument-hint".into()), Value::String(clean_hint.clone()));
    }
    if !clean_tools.is_empty() {
        fm.insert(Value::String("tools".into()), Value::Sequence(clean_tools.iter().cloned().map(Value::String).collect()));
    }
    if !clean_model.is_empty() {
        fm.insert(Value::String("model".into()), Value::String(clean_model.clone()));
    }
    if !clean_tags.is_empty() {
        fm.insert(Value::String("tags".into()), Value::Sequence(clean_tags.iter().cloned().map(Value::String).collect()));
    }
    if !clean_cat.is_empty() {
        fm.insert(Value::String("category".into()), Value::String(clean_cat.clone()));
    }
    if pinned {
        fm.insert(Value::String("pinned".into()), Value::Bool(true));
    }
    fm.insert(Value::String("origin".into()), Value::String(clean_origin.clone()));
    fm.insert(Value::String("created".into()), Value::String(created.clone()));
    fm.insert(Value::String("updated".into()), Value::String(updated.clone()));
    fm.insert(Value::String("revision".into()), Value::Number(revision.into()));
    if !clean_repo.is_empty() {
        fm.insert(Value::String("source_repo".into()), Value::String(clean_repo.clone()));
    }
    if !clean_commit.is_empty() {
        fm.insert(Value::String("source_commit".into()), Value::String(clean_commit.clone()));
    }
    let source_hash = existing.as_ref().map(|e| e.source_hash.clone()).unwrap_or_default();
    if !source_hash.is_empty() {
        fm.insert(Value::String("source_hash".into()), Value::String(source_hash.clone()));
    }
    let yaml = serde_yaml::to_string(&Value::Mapping(fm)).map_err(|e| e.to_string())?;
    let content = format!("---\n{yaml}---\n\n{clean_body}\n");

    let target = if kind == "skills" {
        if is_synth {
            vault.join("skills").join("synthesized").join(name).join("SKILL.md")
        } else {
            vault.join("skills").join(name).join("SKILL.md")
        }
    } else {
        vault.join(kind).join(format!("{name}.md"))
    };
    write_atomic_md(&target, &content)?;
    if kind == "skills" {
        let flat = vault.join("skills").join(format!("{name}.md"));
        if flat.is_file() {
            let _ = fs::remove_file(flat);
        }
        let stale_dir = if is_synth {
            vault.join("skills").join(name)
        } else {
            vault.join("skills").join("synthesized").join(name)
        };
        if stale_dir.is_dir() {
            let _ = fs::remove_dir_all(stale_dir);
        }
    }

    let resolved_cat = if clean_cat.is_empty() {
        infer_category(name, desc, &clean_tags)
    } else {
        clean_cat
    };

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
        source_repo: clean_repo,
        source_commit: clean_commit,
        category: resolved_cat,
        pinned,
        synthesized: is_synth,
        created,
        revision,
        argument_hint: clean_hint,
        source_hash,
    })
}

/// Record the upstream fingerprint on an imported vault item (frontmatter `source_hash`); the rest of the file is kept.
pub(crate) fn set_source_hash(vault: &Path, kind: &str, name: &str, hash: &str) -> Result<(), String> {
    let item = scan_vault(vault)
        .into_iter()
        .find(|i| i.kind == kind && i.name == name)
        .ok_or_else(|| format!("no vault {kind} named \"{name}\""))?;
    let path = vault.join(&item.path);
    let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let (mut fm, body) = split_frontmatter(&text);
    fm.insert(Value::String("source_hash".into()), Value::String(hash.to_string()));
    let yaml = serde_yaml::to_string(&Value::Mapping(fm)).map_err(|e| e.to_string())?;
    write_atomic_md(&path, &format!("---\n{yaml}---\n\n{}\n", body.trim()))
}

fn trash_vault_item_no_snapshot(vault: &Path, kind: &str, name: &str) -> Result<Trashed, String> {
    if !is_kind(kind) {
        return Err(KIND_ERROR.into());
    }
    let name = name.trim();
    if !valid_name(name) {
        return Err("invalid library item name".into());
    }
    let synth_folder = vault.join("skills").join("synthesized").join(name);
    let folder = vault.join(kind).join(name);
    let flat = vault.join(kind).join(format!("{name}.md"));
    let src = if kind == "skills" && synth_folder.is_dir() {
        synth_folder
    } else if folder.is_dir() {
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
    let original = crate::rel_string(vault, &src).replace('\\', "/");
    fs::rename(&src, &dest).map_err(|e| e.to_string())?;
    Ok(Trashed { trash: dest.file_name().unwrap_or_default().to_string_lossy().to_string(), original })
}

/// Move a vault skill or agent into `<vault>/_trash/` (recoverable via filesystem or git).
pub fn delete_vault_item(vault: &Path, kind: &str, name: &str) -> Result<(), String> {
    trash_vault_item_no_snapshot(vault, kind, name)?;
    if vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: remove {kind}/{}", name.trim()));
    }
    Ok(())
}

/// One library entry moved to `_trash/` by a delete: enough to put it back.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Trashed {
    /// Folder or file name inside `<vault>/_trash/`
    pub trash: String,
    /// Original vault-relative path, `/`-separated (e.g. `skills/pdf`, `agents/reviewer.md`, `skills/synthesized/x`)
    pub original: String,
}

/// Move many vault skills/agents/commands into `<vault>/_trash/` with a single git commit.
/// Returns what was moved so the caller can offer Undo ([`restore_vault_items`]).
pub fn delete_vault_items_bulk(vault: &Path, targets: &[(String, String)]) -> Result<Vec<Trashed>, String> {
    let mut moved = vec![];
    for (kind, name) in targets {
        if let Ok(t) = trash_vault_item_no_snapshot(vault, kind, name) {
            moved.push(t);
        }
    }
    if !moved.is_empty() && vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: remove {} items", moved.len()));
    }
    Ok(moved)
}

/// A path a library entry may live at: `<kind>/<name>`, `<kind>/<name>.md` or `skills/synthesized/<name>`.
fn valid_library_path(original: &str) -> bool {
    let parts: Vec<&str> = original.split('/').collect();
    let leaf_ok = |s: &str| valid_name(s.strip_suffix(".md").unwrap_or(s));
    match parts.as_slice() {
        [kind, leaf] => is_kind(kind) && leaf_ok(leaf),
        ["skills", "synthesized", leaf] => valid_name(leaf),
        _ => false,
    }
}

/// Undo a delete: move entries back from `_trash/` to where they were. Skips anything whose original
/// place is taken again or whose paths do not look like library entries. One git commit.
pub fn restore_vault_items(vault: &Path, items: &[Trashed]) -> Result<usize, String> {
    let mut restored = 0usize;
    for t in items {
        let trash_ok = t.trash.starts_with("library-") && !t.trash.contains(['/', '\\']) && !t.trash.contains("..");
        if !trash_ok || !valid_library_path(&t.original) {
            continue;
        }
        let src = vault.join("_trash").join(&t.trash);
        let dest = t.original.split('/').fold(vault.to_path_buf(), |p, c| p.join(c));
        if !src.exists() || dest.exists() {
            continue;
        }
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if fs::rename(&src, &dest).is_ok() {
            restored += 1;
        }
    }
    if restored > 0 && vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: restore {restored} items"));
    }
    Ok(restored)
}

/// Bulk-update explicit category and/or pinned state on many vault items with one git commit.
pub fn update_vault_items_bulk(
    vault: &Path,
    targets: &[(String, String)],
    category: Option<&str>,
    pinned: Option<bool>,
) -> Result<usize, String> {
    if targets.is_empty() || (category.is_none() && pinned.is_none()) {
        return Ok(0);
    }
    let wanted: std::collections::HashSet<(String, String)> = targets.iter().cloned().collect();
    let existing = scan_vault(vault);
    let mut updated = 0usize;
    for item in existing {
        if !wanted.contains(&(item.kind.clone(), item.name.clone())) {
            continue;
        }
        let next_cat = category.unwrap_or(&item.category);
        let next_pin = pinned.unwrap_or(item.pinned);
        write_vault_item_no_snapshot(
            vault,
            &item.kind,
            &item.name,
            &item.description,
            &item.body,
            &item.tools,
            &item.model,
            &item.tags,
            &item.origin,
            &item.source_repo,
            &item.source_commit,
            next_cat,
            next_pin,
        )?;
        updated += 1;
    }
    if updated > 0 && vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: update {updated} items"));
    }
    Ok(updated)
}

/// Rename a vault skill or agent and update any linked references in saved memories.
pub fn rename_vault_item(vault: &Path, kind: &str, old_name: &str, new_name: &str) -> Result<Item, String> {
    if !is_kind(kind) {
        return Err(KIND_ERROR.into());
    }
    let old_name = old_name.trim();
    let new_name = new_name.trim();
    if !valid_name(old_name) || !valid_name(new_name) {
        return Err("name must be lowercase letters, digits, or dashes (e.g. my-skill)".into());
    }
    if kind == "skills" && new_name == "synthesized" {
        return Err("\"synthesized\" is a reserved folder name".into());
    }
    let items = scan_vault(vault);
    let existing = find(&items, kind, old_name)
        .ok_or_else(|| format!("no vault {kind} named \"{old_name}\""))?
        .clone();
    if old_name == new_name {
        return Ok(existing);
    }
    if find(&items, kind, new_name).is_some() {
        return Err(format!("a {kind} named \"{new_name}\" already exists"));
    }

    let created = write_vault_item_ext(
        vault,
        kind,
        new_name,
        &existing.description,
        &existing.body,
        &existing.tools,
        &existing.model,
        &existing.tags,
        &existing.origin,
        &existing.source_repo,
        &existing.source_commit,
        &existing.category,
        existing.pinned,
        Some(&existing.argument_hint),
    )?;

    if kind == "skills" {
        let old_synth = vault.join("skills").join("synthesized").join(old_name);
        if old_synth.is_dir() {
            let _ = fs::remove_dir_all(old_synth);
        }
    }
    let old_folder = vault.join(kind).join(old_name);
    let old_flat = vault.join(kind).join(format!("{old_name}.md"));
    if old_folder.is_dir() {
        let _ = fs::remove_dir_all(old_folder);
    } else if old_flat.is_file() {
        let _ = fs::remove_file(old_flat);
    }

    let prefix = singular(kind);
    crate::memory::rename_linked_target(vault, &format!("{prefix}:{old_name}"), &format!("{prefix}:{new_name}"));

    if vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("library: rename {kind}/{old_name} -> {new_name}"));
    }
    Ok(created)
}

pub fn find<'a>(items: &'a [Item], kind: &str, name: &str) -> Option<&'a Item> {
    items.iter().find(|i| i.kind == kind && i.name == name)
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct SkillRecommendation {
    pub item: Item,
    pub reason: String,
}

const TWO_LETTER_TOPICS: &[&str] = &["ui", "ux", "db", "ci", "cd", "js", "ts", "go", "ai", "os"];

fn topic_tokens(s: &str) -> std::collections::HashSet<String> {
    s.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 3 || TWO_LETTER_TOPICS.contains(w))
        .map(String::from)
        .collect()
}

/// Recommend relevant skills/agents from explicit `linked` references on recalled memories and topic/tag overlap.
pub fn recommend_skills(
    vault: &Path,
    workspace: Option<&Path>,
    memories: &[crate::memory::Memory],
    query: &str,
    limit: usize,
) -> Vec<SkillRecommendation> {
    if limit == 0 {
        return vec![];
    }
    let items = scan_combined(Some(vault), workspace);
    if items.is_empty() {
        return vec![];
    }

    let mut q_tokens = topic_tokens(query);
    for m in memories {
        q_tokens.extend(topic_tokens(&m.name));
        q_tokens.extend(topic_tokens(&m.trigger));
        q_tokens.extend(topic_tokens(&m.scope));
        for t in &m.tags {
            q_tokens.extend(topic_tokens(t));
        }
    }
    let q_lower = query.to_lowercase();

    let mut scored: Vec<(usize, Item, String)> = vec![];
    for item in items {
        let link_key = format!("{}:{}", singular(&item.kind), item.name);
        if let Some(linked_mem) = memories.iter().find(|m| m.linked.iter().any(|l| l.eq_ignore_ascii_case(&link_key))) {
            scored.push((100, item, format!("linked from {}", linked_mem.name)));
            continue;
        }
        if q_tokens.is_empty() {
            continue;
        }
        let name_phrase = item.name.replace(['-', '_'], " ").to_lowercase();
        let name_toks = topic_tokens(&item.name);
        let tag_toks: std::collections::HashSet<String> = item.tags.iter().flat_map(|t| topic_tokens(t)).collect();
        let desc_toks = topic_tokens(&item.description);

        let mut score = 0usize;
        let mut distinct = 0usize;
        if name_phrase.chars().count() >= 3 && (q_lower.contains(&name_phrase) || q_lower.contains(&item.name.to_lowercase())) {
            score += 4;
            distinct += 2;
        }
        for tok in &q_tokens {
            let mut hit = false;
            if tag_toks.contains(tok) {
                score += 4;
                hit = true;
            }
            if name_toks.contains(tok) {
                score += 3;
                hit = true;
            }
            if desc_toks.contains(tok) {
                score += 1;
                hit = true;
            }
            if hit {
                distinct += 1;
            }
        }
        if score >= 4 || distinct >= 2 {
            scored.push((score, item, "matches topic".into()));
        }
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0).then((a.1.kind.as_str(), a.1.name.as_str()).cmp(&(b.1.kind.as_str(), b.1.name.as_str()))));
    scored
        .into_iter()
        .take(limit)
        .map(|(_, item, reason)| SkillRecommendation { item, reason })
        .collect()
}

/// Text an agent should follow to apply a skill or adopt an agent role.
pub fn instructions(item: &Item, task: Option<&str>) -> String {
    let task = task.map(str::trim).filter(|t| !t.is_empty());
    if item.kind == "commands" {
        // Claude Code commands take their input through `$ARGUMENTS`; fill it with the task when one is given.
        let mut head = format!("Run the command \"/{}\": {}", item.name, item.description);
        if !item.argument_hint.is_empty() {
            head.push_str(&format!("\nArguments: {}", item.argument_hint));
        }
        if !item.tools.is_empty() {
            head.push_str(&format!("\nAllowed tools: {}", item.tools.join(", ")));
        }
        let uses_args = item.body.contains("$ARGUMENTS");
        let body = item.body.replace("$ARGUMENTS", task.unwrap_or(""));
        let mut s = format!("{head}\n\n{body}");
        if let Some(t) = task.filter(|_| !uses_args) {
            s.push_str(&format!("\n\nArguments / task: {t}"));
        }
        return s;
    }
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
    if let Some(t) = task {
        s.push_str(&format!("\n\nTask: {t}"));
    }
    s
}

/// Words that say what kind of thing is wanted rather than what it is about.
const SEARCH_NOISE: &[&str] = &[
    "a", "an", "and", "the", "for", "with", "to", "of", "in", "on", "or", "my", "me", "some", "any", "skill", "skills",
    "agent", "agents", "command", "commands", "tool", "tools", "help", "helper",
];

fn search_terms(query: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for w in query.to_lowercase().split(|c: char| !c.is_alphanumeric()) {
        if !w.is_empty() && !SEARCH_NOISE.contains(&w) && !out.iter().any(|o| o == w) {
            out.push(w.to_string());
        }
    }
    out
}

fn search_words(s: &str) -> Vec<String> {
    s.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}

/// Loose word match: "analysis" finds "analytics"/"analyst", "tests" finds "test",
/// but "excel" does not find "excellence" (short terms only allow short endings).
fn word_matches(term: &str, word: &str) -> bool {
    if term == word {
        return true;
    }
    let tlen = term.chars().count();
    let wlen = word.chars().count();
    if tlen <= 5 {
        if word.starts_with(term) && wlen <= tlen + 3 && tlen >= 3 {
            return true;
        }
    } else {
        let stem: String = term.chars().take((tlen - 3).max(5)).collect();
        if word.starts_with(&stem) {
            return true;
        }
    }
    wlen >= 4 && term.starts_with(word) && tlen <= wlen + 3
}

/// Result of [`search`]: items that match every query word, then items that match some of them.
pub struct SearchResult<'a> {
    pub full: Vec<&'a Item>,
    pub partial: Vec<&'a Item>,
    /// true when a category was given and no item of the wanted kind has it
    pub unknown_category: bool,
}

/// Library search used by the MCP `list_library` tool: kind and category filters, then a ranked
/// word search over name (strongest), tags, category and description. Without a query everything
/// that passes the filters is returned in library order.
pub fn search<'a>(items: &'a [Item], kind: Option<&str>, query: Option<&str>, category: Option<&str>) -> SearchResult<'a> {
    let category = category.map(|c| c.trim().to_lowercase()).filter(|c| !c.is_empty());
    let of_kind: Vec<&Item> = items.iter().filter(|i| kind.is_none_or(|k| k == i.kind)).collect();
    let in_cat: Vec<&Item> = of_kind
        .iter()
        .copied()
        .filter(|i| {
            category.as_ref().is_none_or(|c| {
                i.category.to_lowercase().contains(c.as_str()) || (c.contains("synth") && i.synthesized) || (c.contains("pin") && i.pinned)
            })
        })
        .collect();
    let unknown_category = category.is_some() && in_cat.is_empty();
    let terms = query.map(search_terms).unwrap_or_default();
    if terms.is_empty() {
        return SearchResult { full: in_cat, partial: vec![], unknown_category };
    }
    let phrase = terms.join(" ");
    let mut scored: Vec<(usize, usize, &Item)> = vec![];
    for item in in_cat {
        let name_words = search_words(&item.name);
        let tag_words: Vec<String> = item.tags.iter().flat_map(|t| search_words(t)).collect();
        let cat_words = search_words(&item.category);
        let desc_words = search_words(&item.description);
        let mut score = 0usize;
        let mut hits = 0usize;
        for t in &terms {
            // exact word = 2, loose ending ("analytics" for "analysis") = 1, times the field weight; best field wins
            let field = |ws: &[String], weight: usize| {
                if ws.iter().any(|w| w == t) {
                    weight * 2
                } else if ws.iter().any(|w| word_matches(t, w)) {
                    weight
                } else {
                    0
                }
            };
            let s = field(&name_words, 6).max(field(&tag_words, 4)).max(field(&cat_words, 3)).max(field(&desc_words, 1));
            if s > 0 {
                hits += 1;
                score += s;
            }
        }
        if hits == 0 {
            continue;
        }
        if terms.len() > 1 && name_words.join(" ").contains(&phrase) {
            score += 6;
        }
        score += usize::from(item.pinned) * 2 + usize::from(item.synthesized) * 2;
        scored.push((hits, score, item));
    }
    scored.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)).then(a.2.name.cmp(&b.2.name)));
    let n = terms.len();
    let (full, partial): (Vec<_>, Vec<_>) = scored.into_iter().partition(|(hits, _, _)| *hits == n);
    SearchResult {
        full: full.into_iter().map(|x| x.2).collect(),
        // a word matched only in passing is noise once other items match everything
        partial: partial.into_iter().filter(|(_, score, _)| *score >= 3 || n == 1).map(|x| x.2).collect(),
        unknown_category,
    }
}

/// Distinct categories of the items (of a kind), sorted, for "did you mean" messages.
pub fn categories(items: &[Item], kind: Option<&str>) -> Vec<String> {
    let mut c: Vec<String> = items.iter().filter(|i| kind.is_none_or(|k| k == i.kind)).map(|i| i.category.clone()).collect();
    c.sort();
    c.dedup();
    c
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
            source_repo: String::new(),
            source_commit: String::new(),
            category: "General".into(),
            pinned: false,
            synthesized: false,
            created: String::new(),
            revision: 1,
            argument_hint: String::new(),
            source_hash: String::new(),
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

        // Large 25k-char skill saves cleanly (cap is 100k)
        let big_body = "step ".repeat(5000);
        assert!(big_body.len() == 25_000);
        let big = save_vault_item(&v, "skills", "long-playbook", "Long guide", &big_body, &[], "", &[], "user").unwrap();
        assert_eq!(big.body.len(), 24_999);

        // Delete moves to _trash/
        delete_vault_item(&v, "skills", "pwa").unwrap();
        assert!(!v.join("skills/pwa").exists());
        assert!(fs::read_dir(v.join("_trash")).unwrap().next().is_some());

        // Provenance + recommendations
        let imp = save_vault_item_with_source(
            &v,
            "skills",
            "mobile-ui-craft",
            "Responsive mobile layout and touch targets",
            "Keep interactive elements >= 44px.",
            &[],
            "",
            &["mobile".into(), "ui".into()],
            "repo-import",
            "https://github.com/example/skills",
            "abc1234",
            "",
            true,
        )
        .unwrap();
        assert_eq!(imp.source_repo, "https://github.com/example/skills");
        assert_eq!(imp.source_commit, "abc1234");
        assert_eq!(imp.category, "UI & Design");
        assert!(imp.pinned);
        let rescanned = scan_vault(&v);
        assert_eq!(find(&rescanned, "skills", "mobile-ui-craft").unwrap().source_commit, "abc1234");

        let mut linked_mem = crate::memory::Memory {
            slug: "button-spacing".into(),
            name: "Button spacing".into(),
            description: "Spacing rule".into(),
            mtype: "lesson".into(),
            scope: "global".into(),
            surface: "digest".into(),
            share: "any".into(),
            confidence: "high".into(),
            source: "user-stated".into(),
            origin: "user".into(),
            created: String::new(),
            last_confirmed: String::new(),
            expires: String::new(),
            tags: vec![],
            updates: String::new(),
            trigger: String::new(),
            status: String::new(),
            review_on: String::new(),
            linked: vec!["agent:reviewer".into()],
            nudge: String::new(),
            cue: String::new(),
            file_globs: vec![],
            body: "Details".into(),
        };
        let recs = recommend_skills(&v, None, std::slice::from_ref(&linked_mem), "reviewing ui buttons", 3);
        assert_eq!(recs[0].item.name, "reviewer");
        assert!(recs[0].reason.contains("linked from Button spacing"));
        assert!(recs.iter().any(|r| r.item.name == "mobile-ui-craft"));

        linked_mem.linked.clear();
        assert!(recommend_skills(&v, None, &[], "quantum astrophysics", 3).is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn infer_category_rename_and_bulk_crud() {
        assert_eq!(infer_category("a11y-audit", "WCAG accessibility audit", &[]), "UI & Design");
        assert_eq!(infer_category("agent-designer", "Multi-agent LLM workflow", &[]), "AI & Agents");
        assert_eq!(infer_category("gdpr-dsgvo-expert", "Privacy and ISO compliance", &[]), "Security & Compliance");
        assert_eq!(infer_category("k8s-deploy", "Kubernetes deployment", &[]), "DevOps & Cloud");
        assert_eq!(infer_category("ab-test-setup", "Marketing conversion funnel", &[]), "Product & Marketing");
        assert_eq!(infer_category("misc-helper", "Utility script", &[]), "General");

        let root = tmp("bulk-crud");
        let v = root.join("vault");
        crate::memory::init_vault(&v).unwrap();
        save_vault_item_with_source(&v, "skills", "skill-one", "First", "Body 1", &[], "", &[], "user", "", "", "", false).unwrap();
        save_vault_item_with_source(&v, "skills", "skill-two", "Second", "Body 2", &[], "", &[], "user", "", "", "", false).unwrap();

        // Save linked memory referencing skill:skill-one, then rename it
        crate::memory::remember(
            &v,
            crate::memory::Req {
                name: "Linked dec".into(),
                description: "Decision".into(),
                body: "Body".into(),
                mtype: "decision".into(),
                linked: vec!["skill:skill-one".into()],
                explicit: true,
                origin: "test".into(),
                ..Default::default()
            },
        )
        .unwrap();

        let renamed = rename_vault_item(&v, "skills", "skill-one", "skill-renamed").unwrap();
        assert_eq!(renamed.name, "skill-renamed");
        assert!(!v.join("skills/skill-one").exists());
        assert!(v.join("skills/skill-renamed/SKILL.md").is_file());
        let mem = crate::memory::scan(&v).into_iter().find(|m| m.slug == "linked-dec").unwrap();
        assert_eq!(mem.linked, ["skill:skill-renamed"]);

        // Bulk update category + pinned
        let targets = vec![("skills".into(), "skill-renamed".into()), ("skills".into(), "skill-two".into())];
        assert_eq!(update_vault_items_bulk(&v, &targets, Some("Architecture & Review"), Some(true)).unwrap(), 2);
        let after = scan_vault(&v);
        assert!(after.iter().all(|i| i.category == "Architecture & Review" && i.pinned));

        // Bulk delete, then undo it
        let moved = delete_vault_items_bulk(&v, &targets).unwrap();
        assert_eq!(moved.len(), 2);
        assert!(moved.iter().all(|t| t.original.starts_with("skills/") && t.trash.starts_with("library-skills-")));
        assert!(scan_vault(&v).is_empty());
        let evil = Trashed { trash: "../x".into(), original: "../../outside".into() };
        assert_eq!(restore_vault_items(&v, &[evil]).unwrap(), 0);
        assert_eq!(restore_vault_items(&v, &moved).unwrap(), 2);
        assert_eq!(scan_vault(&v).len(), 2);
        // restoring again is a no-op (already back in place)
        assert_eq!(restore_vault_items(&v, &moved).unwrap(), 0);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn synthesized_skills_live_in_dedicated_folder_and_track_revisions() {
        let root = tmp("synth-folder");
        let v = root.join("vault");
        crate::memory::init_vault(&v).unwrap();

        // Reserved folder name cannot be overwritten as a skill slug
        assert!(save_vault_item_with_source(&v, "skills", "synthesized", "Bad", "Body", &[], "", &[], "user", "", "", "", false).is_err());

        // Synthesized skill writes into skills/synthesized/<name>/SKILL.md at revision 1
        let s1 = save_vault_item_with_source(
            &v,
            "skills",
            "local-craft",
            "First craft summary",
            "Step one.",
            &[],
            "",
            &["craft".into()],
            "synthesized",
            "",
            "",
            "",
            false,
        )
        .unwrap();
        assert!(s1.synthesized);
        assert_eq!(s1.revision, 1);
        assert!(!s1.created.is_empty());
        assert_eq!(s1.path, "skills/synthesized/local-craft/SKILL.md");
        assert!(v.join("skills/synthesized/local-craft/SKILL.md").is_file());
        assert!(!v.join("skills/local-craft").exists());

        // Metadata-only save (pinning/categorizing) keeps revision at 1
        let s1_pinned = save_vault_item_with_source(
            &v,
            "skills",
            "local-craft",
            "First craft summary",
            "Step one.",
            &[],
            "",
            &["craft".into()],
            "synthesized",
            "",
            "",
            "UI & Design",
            true,
        )
        .unwrap();
        assert_eq!(s1_pinned.revision, 1);
        assert!(s1_pinned.pinned);

        // Content change increments revision to 2 and preserves created date
        let s2 = save_vault_item_with_source(
            &v,
            "skills",
            "local-craft",
            "Refined craft summary",
            "Step one.\nStep two.",
            &[],
            "",
            &["craft".into()],
            "synthesized",
            "",
            "",
            "UI & Design",
            true,
        )
        .unwrap();
        assert_eq!(s2.revision, 2);
        assert_eq!(s2.created, s1.created);

        // Renaming a synthesized skill keeps it inside skills/synthesized/ and removes the old folder
        let renamed = rename_vault_item(&v, "skills", "local-craft", "local-craft-v2").unwrap();
        assert_eq!(renamed.path, "skills/synthesized/local-craft-v2/SKILL.md");
        assert!(renamed.synthesized);
        assert!(!v.join("skills/synthesized/local-craft").exists());

        // Deleting a synthesized skill trashes it from skills/synthesized/
        delete_vault_item(&v, "skills", "local-craft-v2").unwrap();
        assert!(scan_vault(&v).is_empty());

        let _ = fs::remove_dir_all(&root);
    }
}
