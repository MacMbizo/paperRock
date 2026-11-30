//! Engineering Hub: local-cached registry for external repositories, specs, component libraries,
//! skill packs, and CLI tools, indexed into lightweight manifests (`<vault>/hub/<slug>.md` +
//! optional `<vault>/hub/<slug>.catalog.json`) with shallow clones in `<vault>/_cache/repos/<slug>/`.

use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Value};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::library::split_frontmatter;
use crate::memory::{self, looks_secret, slugify};
use crate::skills_engine::{safety_scan, validate_git_url};

pub const KINDS: &[&str] = &["skill", "reference", "library", "tool"];
pub const DEFAULT_STACKS: &[&str] = &[
    "Design Studio",
    "3D & Motion",
    "Frontend & UI",
    "AI & Agents",
    "Backend & APIs",
    "Testing & QA",
    "DevOps & Cloud",
    "Data & Research",
    "General",
];

const MAX_SUBITEMS: usize = 300;
const MAX_BODY_CHARS: usize = 6_000;
const MAX_SUBITEM_CHARS: usize = 24_000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SubItem {
    pub name: String,
    pub title: String,
    pub description: String,
    pub rel_path: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct HubResource {
    pub slug: String,
    pub name: String,
    /// "skill" | "reference" | "library" | "tool"
    pub kind: String,
    pub stack: String,
    pub description: String,
    #[serde(default)]
    pub repo: String,
    #[serde(default)]
    pub commit: String,
    #[serde(default)]
    pub install_cmd: String,
    #[serde(default)]
    pub run_cmd: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub cached: bool,
    #[serde(default)]
    pub subitems: Vec<SubItem>,
    #[serde(default)]
    pub safety_flags: Vec<String>,
    #[serde(default)]
    pub updated: String,
    #[serde(default)]
    pub body: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct StackSummary {
    pub name: String,
    pub count: usize,
    pub subitem_count: usize,
    pub kinds: Vec<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct HubSearchHit {
    pub resource_slug: String,
    pub resource_name: String,
    pub kind: String,
    pub stack: String,
    pub description: String,
    pub matched_subitem: Option<SubItem>,
    pub score: usize,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct HubIngestFailure {
    pub source: String,
    pub reason: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct HubIngestResult {
    pub imported: Vec<HubResource>,
    pub failed: Vec<HubIngestFailure>,
}

fn valid_slug(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 80
        && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !s.starts_with('-')
        && !s.ends_with('-')
}

fn hub_dir(vault: &Path) -> PathBuf {
    vault.join("hub")
}

fn cache_dir(vault: &Path, slug: &str) -> PathBuf {
    vault.join("_cache").join("repos").join(slug)
}

fn catalog_path(vault: &Path, slug: &str) -> PathBuf {
    hub_dir(vault).join(format!("{slug}.catalog.json"))
}

fn note_path(vault: &Path, slug: &str) -> PathBuf {
    hub_dir(vault).join(format!("{slug}.md"))
}

fn str_of(m: &Mapping, k: &str) -> String {
    match m.get(k) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn list_of(m: &Mapping, k: &str) -> Vec<String> {
    match m.get(k) {
        Some(Value::Sequence(s)) => s
            .iter()
            .filter_map(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect(),
        Some(Value::String(s)) => s
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect(),
        _ => vec![],
    }
}

fn bool_of(m: &Mapping, k: &str) -> bool {
    match m.get(k) {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => matches!(s.trim().to_lowercase().as_str(), "true" | "yes" | "1"),
        _ => false,
    }
}

#[cfg(windows)]
fn no_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000);
}
#[cfg(not(windows))]
fn no_window(_: &mut Command) {}

fn run_git(args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd.args(args);
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| format!("could not run git: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if msg.is_empty() { "git command failed".into() } else { msg })
    }
}

fn write_atomic_text(path: &Path, text: &str) -> Result<(), String> {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn trash_file_or_dir(vault: &Path, src: &Path, label: &str) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    let trash_dir = vault.join("_trash");
    fs::create_dir_all(&trash_dir).map_err(|e| e.to_string())?;
    let base = format!("hub-{label}-{}", memory::today());
    let mut dest = trash_dir.join(&base);
    let mut n = 2;
    while dest.exists() {
        dest = trash_dir.join(format!("{base}-{n}"));
        n += 1;
    }
    fs::rename(src, dest).map_err(|e| e.to_string())
}

/// Extract repository URLs or a single local folder path from pasted text (e.g. a video description full of links).
/// Truncated ellipsis URLs (`...` / `…`) are reported cleanly as failures instead of failing silently.
pub fn extract_sources(raw: &str) -> (Vec<String>, Vec<HubIngestFailure>) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return (
            vec![],
            vec![HubIngestFailure {
                source: String::new(),
                reason: "Paste one or more GitHub URLs or choose a local folder.".into(),
            }],
        );
    }
    // Single-line existing local folder path
    if !trimmed.contains('\n') && Path::new(trimmed).is_dir() {
        return (vec![trimmed.to_string()], vec![]);
    }

    let mut seen = HashSet::new();
    let mut urls = vec![];
    let mut failures = vec![];

    for token in trimmed.split(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | '[' | ']' | '<' | '>' | '"' | '\'' | ',')) {
        let mut candidate = token;
        if let Some(pos) = candidate.find("https://").or_else(|| candidate.find("http://")).or_else(|| candidate.find("git@")) {
            candidate = &candidate[pos..];
        }
        if candidate.contains("...") || candidate.contains('…') {
            if candidate.starts_with("https://") || candidate.starts_with("http://") || candidate.starts_with("git@") {
                failures.push(HubIngestFailure {
                    source: candidate.trim_end_matches(|c: char| matches!(c, ')' | ']' | '>')).to_string(),
                    reason: "URL is truncated with '...' — copy and paste the full GitHub URL.".into(),
                });
            }
            continue;
        }
        let clean = candidate.trim_matches(|c: char| matches!(c, '.' | ';' | ':' | '!' | '?' | ')' | ']' | '>' | '/'));
        if !(clean.starts_with("https://") || clean.starts_with("http://") || clean.starts_with("git@")) {
            continue;
        }
        if let Ok(valid) = validate_git_url(clean) {
            // Strip `/tree/main/...` or `/blob/...` suffixes? Keep repo root URL when clearly a github.com/owner/repo/extra link.
            let canonical = canonicalize_github_url(&valid);
            if seen.insert(canonical.to_lowercase()) {
                urls.push(canonical);
            }
        }
    }

    if urls.is_empty() && failures.is_empty() {
        if Path::new(trimmed).is_dir() {
            urls.push(trimmed.to_string());
        } else {
            failures.push(HubIngestFailure {
                source: memory::clip(trimmed, 80),
                reason: "No valid repository URLs (https://, http://, git@) or existing folder paths found.".into(),
            });
        }
    }
    (urls, failures)
}

fn canonicalize_github_url(url: &str) -> String {
    if let Some(rest) = url.strip_prefix("https://github.com/").or_else(|| url.strip_prefix("http://github.com/")) {
        let parts: Vec<&str> = rest.split('/').filter(|s| !s.is_empty()).collect();
        if parts.len() >= 2 {
            let repo = parts[1].trim_end_matches(".git");
            return format!("https://github.com/{}/{}", parts[0], repo);
        }
    }
    url.to_string()
}

fn slug_from_source(source: &str, pkg_name: &str, dir: &Path) -> String {
    if let Some(rest) = source.strip_prefix("https://github.com/").or_else(|| source.strip_prefix("http://github.com/")) {
        let parts: Vec<&str> = rest.split('/').filter(|s| !s.is_empty()).collect();
        if let Some(repo) = parts.get(1) {
            if let Some(s) = slugify(repo.trim_end_matches(".git")) {
                return s;
            }
        }
    }
    if !pkg_name.trim().is_empty() {
        let short = pkg_name.rsplit('/').next().unwrap_or(pkg_name);
        if let Some(s) = slugify(short) {
            return s;
        }
    }
    dir.file_name()
        .and_then(|n| n.to_str())
        .and_then(slugify)
        .unwrap_or_else(|| "hub-resource".into())
}

fn clean_md_heading_or_line(s: &str) -> String {
    s.trim()
        .trim_start_matches('#')
        .trim()
        .trim_matches(|c: char| matches!(c, '*' | '`' | '_'))
        .trim()
        .to_string()
}

fn parse_readme(readme: &str) -> (String, String, String, String) {
    let mut title = String::new();
    let mut desc = String::new();
    let mut install_cmd = String::new();
    let mut run_cmd = String::new();

    let mut in_code = false;
    let mut para_lines: Vec<String> = vec![];
    for raw in readme.lines() {
        let line = raw.trim();
        if line.starts_with("```") {
            in_code = !in_code;
            continue;
        }
        if in_code {
            let low = line.to_lowercase();
            if install_cmd.is_empty()
                && (low.starts_with("npm i")
                    || low.starts_with("npm install")
                    || low.starts_with("pnpm add")
                    || low.starts_with("bun add")
                    || low.starts_with("pip install")
                    || low.starts_with("cargo install")
                    || low.starts_with("uv tool install"))
            {
                install_cmd = memory::clip(line, 180);
            }
            if run_cmd.is_empty()
                && (low.starts_with("npx ")
                    || low.starts_with("uvx ")
                    || low.starts_with("pnpx ")
                    || low.starts_with("bunx ")
                    || low.starts_with("claude ")
                    || low.starts_with("/"))
                && !low.starts_with("//")
            {
                run_cmd = memory::clip(line, 180);
            }
            continue;
        }
        if title.is_empty() && line.starts_with("# ") {
            title = clean_md_heading_or_line(line);
            continue;
        }
        if line.is_empty() {
            if !para_lines.is_empty() && desc.is_empty() {
                desc = para_lines.join(" ");
            }
            continue;
        }
        if !desc.is_empty() {
            continue;
        }
        if line.starts_with('#')
            || line.starts_with("![")
            || line.starts_with("[![")
            || line.starts_with('<')
            || line.starts_with("---")
        {
            continue;
        }
        para_lines.push(line.to_string());
    }
    if desc.is_empty() && !para_lines.is_empty() {
        desc = para_lines.join(" ");
    }
    (title, memory::clip(&desc, 260), install_cmd, run_cmd)
}

fn read_pkg_json(dir: &Path) -> (String, String, Vec<String>, bool) {
    let Ok(text) = fs::read_to_string(dir.join("package.json")) else {
        return (String::new(), String::new(), vec![], false);
    };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
        return (String::new(), String::new(), vec![], false);
    };
    let name = v["name"].as_str().unwrap_or("").trim().to_string();
    let desc = v["description"].as_str().unwrap_or("").trim().to_string();
    let keywords = v["keywords"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_lowercase()))
                .filter(|s| !s.is_empty())
                .take(10)
                .collect()
        })
        .unwrap_or_default();
    let has_bin = v.get("bin").is_some_and(|b| !b.is_null());
    (name, desc, keywords, has_bin)
}

fn infer_stack(text: &str) -> String {
    let low = text.to_lowercase();
    let rules: &[(&str, &[&str])] = &[
        ("3D & Motion", &["blender", "threejs", "three.js", "webgl", "3d", "motion", "animate", "animation", "gsap", "framer"]),
        ("Design Studio", &["design.md", "design system", "ui", "ux", "awwwards", "critique", "hallmark", "typography", "taste", "impeccable", "logo", "brand", "site-clone", "react-bits"]),
        ("Frontend & UI", &["react", "tailwind", "css", "svelte", "vue", "component", "nextjs", "frontend"]),
        ("AI & Agents", &["agent", "mcp", "llm", "prompt", "skill", "claude", "gemini", "ollama"]),
        ("Data & Research", &["excel", "csv", "pandas", "data", "analytics", "sql", "research"]),
        ("Testing & QA", &["test", "playwright", "vitest", "jest", "e2e", "benchmark"]),
        ("DevOps & Cloud", &["docker", "kubernetes", "ci", "deploy", "terraform", "aws"]),
        ("Backend & APIs", &["api", "server", "rust", "graphql", "rest", "postgres", "sqlite"]),
    ];
    let mut best = ("General", 0usize);
    for (stack, kws) in rules {
        let score = kws.iter().filter(|k| low.contains(**k)).count();
        if score > best.1 {
            best = (stack, score);
        }
    }
    best.0.to_string()
}

fn subitem_rank(rel_lower: &str) -> u8 {
    if rel_lower.ends_with(".tsx") {
        4
    } else if rel_lower.ends_with(".ts") {
        3
    } else if rel_lower.ends_with(".jsx") {
        2
    } else {
        1
    }
}

fn is_component_dir(rel_lower: &str) -> bool {
    ["components/", "content/", "registry/", "motion/", "effects/", "animations/", "blocks/", "src/"]
        .iter()
        .any(|p| rel_lower.contains(p))
}

struct WalkStats {
    subitems: Vec<(SubItem, u8)>,
    ref_count: usize,
    skill_count: usize,
    lib_count: usize,
    cli_signals: bool,
    safety_sample: String,
}

fn walk_repo(root: &Path, dir: &Path, depth: usize, stats: &mut WalkStats) {
    if depth > 5 || stats.subitems.len() >= MAX_SUBITEMS * 2 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name());

    for e in entries {
        let p = e.path();
        let fname = e.file_name().to_string_lossy().to_string();
        if p.is_dir() {
            let low = fname.to_lowercase();
            if fname.starts_with('.')
                || matches!(
                    low.as_str(),
                    "node_modules" | "dist" | "build" | "target" | ".next" | "vendor" | "__pycache__" | "coverage"
                )
            {
                continue;
            }
            walk_repo(root, &p, depth + 1, stats);
            continue;
        }
        if !p.is_file() {
            continue;
        }
        let rel = crate::rel_string(root, &p);
        let rel_low = rel.to_lowercase();
        let fname_low = fname.to_lowercase();
        let stem = fname.rsplit_once('.').map(|(a, _)| a).unwrap_or(&fname);

        if matches!(fname_low.as_str(), "cargo.toml" | "pyproject.toml" | "setup.py") {
            stats.cli_signals = true;
        }

        // 1. Reference / design spec markdown files
        let is_ref_md = fname_low == "design.md"
            || (fname_low.ends_with(".md")
                && (fname_low.contains("design")
                    || rel_low.contains("design-system")
                    || rel_low.contains("specs/")
                    || rel_low.contains("templates/")
                    || (depth >= 1 && stem.eq_ignore_ascii_case("DESIGN"))));

        // 2. Skill / agent / command markdown files
        let is_skill_md = matches!(fname_low.as_str(), "skill.md" | "agent.md")
            || (fname_low.ends_with(".md")
                && (rel_low.contains("skills/") || rel_low.contains("commands/") || rel_low.contains("agents/"))
                && !matches!(fname_low.as_str(), "readme.md" | "changelog.md" | "contributing.md"));

        // 3. Library / component / motion files
        let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
        let is_comp = matches!(ext.as_str(), "tsx" | "jsx" | "vue" | "svelte")
            || (ext == "ts" && is_component_dir(&rel_low) && !fname_low.ends_with(".d.ts") && !fname_low.contains(".test.") && !fname_low.contains(".spec."));

        if !(is_ref_md || is_skill_md || is_comp) {
            continue;
        }
        if is_ref_md {
            stats.ref_count += 1;
        }
        if is_skill_md {
            stats.skill_count += 1;
        }
        if is_comp {
            stats.lib_count += 1;
        }

        let item_raw = if matches!(fname_low.as_str(), "skill.md" | "agent.md" | "design.md" | "index.tsx" | "index.ts" | "index.jsx") {
            p.parent()
                .and_then(|d| d.file_name())
                .and_then(|n| n.to_str())
                .unwrap_or(stem)
        } else {
            stem
        };
        let Some(name) = slugify(item_raw) else { continue };
        let (title, desc) = if fname_low.ends_with(".md") {
            let txt = fs::read_to_string(&p).unwrap_or_default();
            if stats.safety_sample.len() < 8_000 {
                stats.safety_sample.push_str(&memory::clip(&txt, 600));
                stats.safety_sample.push('\n');
            }
            let (fm, body) = split_frontmatter(&txt);
            let fm_name = str_of(&fm, "name");
            let fm_desc = str_of(&fm, "description");
            let (h, p1, _, _) = parse_readme(&body);
            let final_title = if !fm_name.is_empty() { fm_name } else if !h.is_empty() { h } else { item_raw.to_string() };
            let final_desc = if !fm_desc.is_empty() { fm_desc } else { p1 };
            (final_title, final_desc)
        } else {
            (item_raw.to_string(), format!("Source module at {rel}"))
        };

        let mut tags = vec![];
        if is_ref_md {
            tags.push("spec".into());
        } else if is_skill_md {
            tags.push("skill".into());
        } else {
            tags.push("component".into());
        }
        stats.subitems.push((
            SubItem {
                name,
                title: memory::clip(&title, 100),
                description: memory::clip(&desc, 180),
                rel_path: rel,
                tags,
            },
            subitem_rank(&rel_low),
        ));
    }
}

/// Inspect a local or cached repository folder and produce a classified `HubResource` with indexed sub-items.
pub fn inspect_dir(dir: &Path, source: &str, commit: &str, stack_hint: &str) -> HubResource {
    let (pkg_name, pkg_desc, pkg_keywords, has_bin) = read_pkg_json(dir);
    let readme = fs::read_to_string(dir.join("README.md"))
        .or_else(|_| fs::read_to_string(dir.join("readme.md")))
        .unwrap_or_default();
    let (readme_title, readme_desc, install_cmd, run_cmd) = parse_readme(&readme);

    let mut stats = WalkStats {
        subitems: vec![],
        ref_count: 0,
        skill_count: 0,
        lib_count: 0,
        cli_signals: has_bin,
        safety_sample: String::new(),
    };
    walk_repo(dir, dir, 0, &mut stats);

    // Dedupe subitems by name keeping highest-priority file extension (.tsx > .ts > .jsx > .md)
    let mut best: BTreeMap<String, (SubItem, u8)> = BTreeMap::new();
    for (item, rank) in stats.subitems {
        match best.get(&item.name) {
            Some((_, prev_rank)) if *prev_rank >= rank => {}
            _ => {
                best.insert(item.name.clone(), (item, rank));
            }
        }
    }
    let mut subitems: Vec<SubItem> = best.into_values().map(|(item, _)| item).collect();
    subitems.truncate(MAX_SUBITEMS);

    let slug = slug_from_source(source, &pkg_name, dir);
    let name = if !readme_title.is_empty() {
        readme_title
    } else if !pkg_name.is_empty() {
        pkg_name.clone()
    } else {
        slug.clone()
    };
    let description = if !pkg_desc.is_empty() {
        memory::clip(&pkg_desc, 260)
    } else if !readme_desc.is_empty() {
        readme_desc
    } else {
        format!("External repository imported from {source}")
    };

    let low_all = format!(
        "{slug} {name} {description} {} {}",
        pkg_keywords.join(" "),
        memory::clip(&readme, 1200)
    )
    .to_lowercase();

    let kind = if stats.ref_count >= 2 || slug.contains("design-md") || low_all.contains("awesome design.md") {
        "reference"
    } else if stats.skill_count >= 1 && stats.lib_count < 6 {
        "skill"
    } else if stats.lib_count >= 3
        || pkg_keywords.iter().any(|k| matches!(k.as_str(), "components" | "motion" | "animation" | "ui-library"))
    {
        "library"
    } else if stats.skill_count >= 1 {
        "skill"
    } else if stats.cli_signals || !run_cmd.is_empty() || !install_cmd.is_empty() {
        "tool"
    } else {
        "tool"
    };

    let stack = if !stack_hint.trim().is_empty() {
        stack_hint.trim().to_string()
    } else {
        infer_stack(&low_all)
    };

    let mut tags: Vec<String> = pkg_keywords.into_iter().take(6).collect();
    if tags.is_empty() {
        tags.push(kind.to_string());
    }

    let flags = safety_scan(&format!("{readme}\n{}", stats.safety_sample));
    let body = memory::clip(readme.trim(), MAX_BODY_CHARS);

    HubResource {
        slug,
        name: memory::clip(&name, 100),
        kind: kind.to_string(),
        stack,
        description,
        repo: source.to_string(),
        commit: commit.to_string(),
        install_cmd,
        run_cmd,
        tags,
        pinned: false,
        cached: false,
        subitems,
        safety_flags: flags,
        updated: memory::today(),
        body,
    }
}

/// Scan all saved Hub manifests in `<vault>/hub/*.md` (and their `<slug>.catalog.json` sub-items).
pub fn scan(vault: &Path) -> Vec<HubResource> {
    let dir = hub_dir(vault);
    let Ok(rd) = fs::read_dir(&dir) else { return vec![] };
    let mut items = vec![];
    for e in rd.flatten() {
        let p = e.path();
        if !p.is_file() || p.extension().and_then(|x| x.to_str()) != Some("md") {
            continue;
        }
        let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else { continue };
        if stem.starts_with('_') || !valid_slug(stem) {
            continue;
        }
        let Ok(text) = fs::read_to_string(&p) else { continue };
        let (fm, body) = split_frontmatter(&text);
        let slug = {
            let s = str_of(&fm, "slug");
            if valid_slug(&s) { s } else { stem.to_string() }
        };
        let description = str_of(&fm, "description");
        if description.is_empty() {
            continue;
        }
        let kind_raw = str_of(&fm, "kind");
        let kind = if KINDS.contains(&kind_raw.as_str()) { kind_raw } else { "tool".into() };
        let subitems: Vec<SubItem> = fs::read_to_string(catalog_path(vault, &slug))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        let cached = cache_dir(vault, &slug).is_dir();

        items.push(HubResource {
            slug: slug.clone(),
            name: {
                let n = str_of(&fm, "name");
                if n.is_empty() { slug } else { n }
            },
            kind,
            stack: {
                let st = str_of(&fm, "stack");
                if st.is_empty() { "General".into() } else { st }
            },
            description,
            repo: str_of(&fm, "repo"),
            commit: str_of(&fm, "commit"),
            install_cmd: str_of(&fm, "install_cmd"),
            run_cmd: str_of(&fm, "run_cmd"),
            tags: list_of(&fm, "tags"),
            pinned: bool_of(&fm, "pinned"),
            cached,
            subitems,
            safety_flags: list_of(&fm, "safety_flags"),
            updated: str_of(&fm, "updated"),
            body: body.trim().to_string(),
        });
    }
    items.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    items
}

/// Summaries of populated Engineering Hub stacks.
pub fn stacks(vault: &Path) -> Vec<StackSummary> {
    let items = scan(vault);
    let mut map: BTreeMap<String, (usize, usize, HashSet<String>)> = BTreeMap::new();
    for item in items {
        let e = map.entry(item.stack.clone()).or_insert_with(|| (0, 0, HashSet::new()));
        e.0 += 1;
        e.1 += item.subitems.len();
        e.2.insert(item.kind.clone());
    }
    let mut out: Vec<StackSummary> = map
        .into_iter()
        .map(|(name, (count, subitem_count, kinds_set))| {
            let mut kinds: Vec<String> = kinds_set.into_iter().collect();
            kinds.sort();
            StackSummary {
                name,
                count,
                subitem_count,
                kinds,
            }
        })
        .collect();
    out.sort_by(|a, b| b.count.cmp(&a.count).then(a.name.cmp(&b.name)));
    out
}

fn write_resource_no_snapshot(vault: &Path, mut res: HubResource) -> Result<HubResource, String> {
    if !vault.is_dir() {
        return Err("the memory vault does not exist".into());
    }
    memory::ensure_gitignore(vault);
    let slug = slugify(if res.slug.trim().is_empty() { &res.name } else { &res.slug })
        .filter(|s| valid_slug(s))
        .ok_or_else(|| "slug must contain lowercase letters, digits, or dashes".to_string())?;
    let name = res.name.trim().to_string();
    if name.is_empty() {
        return Err("name is required".into());
    }
    let desc = res.description.trim().to_string();
    if desc.is_empty() || desc.chars().count() > 300 {
        return Err("description is required and must be at most 300 characters".into());
    }
    let kind = if KINDS.contains(&res.kind.as_str()) {
        res.kind.clone()
    } else {
        "tool".to_string()
    };
    let stack = if res.stack.trim().is_empty() {
        "General".to_string()
    } else {
        res.stack.trim().to_string()
    };
    let body = memory::clip(res.body.trim(), 20_000);
    if looks_secret(&format!("{name}\n{desc}\n{body}")) {
        return Err("this looks like it contains a secret or credential; hub manifests must never hold secrets".into());
    }

    res.slug = slug.clone();
    res.name = name;
    res.kind = kind.clone();
    res.stack = stack.clone();
    res.description = desc.clone();
    res.updated = memory::today();
    res.cached = cache_dir(vault, &slug).is_dir();
    res.body = body.clone();

    let mut fm = Mapping::new();
    fm.insert(Value::String("slug".into()), Value::String(slug.clone()));
    fm.insert(Value::String("name".into()), Value::String(res.name.clone()));
    fm.insert(Value::String("kind".into()), Value::String(kind));
    fm.insert(Value::String("stack".into()), Value::String(stack));
    fm.insert(Value::String("description".into()), Value::String(desc.to_string()));
    if !res.repo.trim().is_empty() {
        fm.insert(Value::String("repo".into()), Value::String(res.repo.trim().to_string()));
    }
    if !res.commit.trim().is_empty() {
        fm.insert(Value::String("commit".into()), Value::String(res.commit.trim().to_string()));
    }
    if !res.install_cmd.trim().is_empty() {
        fm.insert(Value::String("install_cmd".into()), Value::String(res.install_cmd.trim().to_string()));
    }
    if !res.run_cmd.trim().is_empty() {
        fm.insert(Value::String("run_cmd".into()), Value::String(res.run_cmd.trim().to_string()));
    }
    if !res.tags.is_empty() {
        fm.insert(
            Value::String("tags".into()),
            Value::Sequence(res.tags.iter().cloned().map(Value::String).collect()),
        );
    }
    if res.pinned {
        fm.insert(Value::String("pinned".into()), Value::Bool(true));
    }
    if !res.safety_flags.is_empty() {
        fm.insert(
            Value::String("safety_flags".into()),
            Value::Sequence(res.safety_flags.iter().cloned().map(Value::String).collect()),
        );
    }
    fm.insert(Value::String("updated".into()), Value::String(res.updated.clone()));

    let yaml = serde_yaml::to_string(&Value::Mapping(fm)).map_err(|e| e.to_string())?;
    let md = format!("---\n{yaml}---\n\n{body}\n");
    write_atomic_text(&note_path(vault, &slug), &md)?;

    let cat_p = catalog_path(vault, &slug);
    if res.subitems.is_empty() {
        let _ = fs::remove_file(cat_p);
    } else {
        let json = serde_json::to_string_pretty(&res.subitems).map_err(|e| e.to_string())?;
        write_atomic_text(&cat_p, &json)?;
    }
    Ok(res)
}

/// Save or update a Hub resource manifest cleanly and commit a git snapshot if enabled.
pub fn save_resource(vault: &Path, res: HubResource) -> Result<HubResource, String> {
    let saved = write_resource_no_snapshot(vault, res)?;
    if vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("hub: save {}", saved.slug));
    }
    Ok(saved)
}

/// Move a Hub resource manifest to `_trash/` and delete its local cache folder.
pub fn delete_resource(vault: &Path, slug: &str) -> Result<(), String> {
    let clean = slug.trim();
    if !valid_slug(clean) {
        return Err("invalid hub resource slug".into());
    }
    let md = note_path(vault, clean);
    if !md.is_file() {
        return Err(format!("no hub resource named \"{clean}\""));
    }
    trash_file_or_dir(vault, &md, &format!("{clean}-md"))?;
    let cat = catalog_path(vault, clean);
    if cat.is_file() {
        let _ = trash_file_or_dir(vault, &cat, &format!("{clean}-catalog"));
    }
    let cache = cache_dir(vault, clean);
    if cache.is_dir() {
        let _ = fs::remove_dir_all(cache);
    }
    if vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("hub: remove {clean}"));
    }
    Ok(())
}

fn clone_into_cache(vault: &Path, slug: &str, url: &str) -> Result<(PathBuf, String), String> {
    memory::ensure_gitignore(vault);
    let dest = cache_dir(vault, slug);
    let _ = fs::remove_dir_all(&dest);
    if let Some(p) = dest.parent() {
        fs::create_dir_all(p).map_err(|e| e.to_string())?;
    }
    let dest_str = dest.to_string_lossy().to_string();
    run_git(&["clone", "--depth", "1", "--single-branch", "--", url, &dest_str])?;
    let commit = run_git(&["-C", &dest_str, "rev-parse", "--short", "HEAD"]).unwrap_or_default();
    Ok((dest, commit))
}

fn ingest_one(vault: &Path, source: &str, default_stack: &str) -> Result<HubResource, String> {
    let existing = scan(vault);
    let local = Path::new(source);
    let (mut res, is_cached) = if local.is_dir() {
        let mut r = inspect_dir(local, source, "", default_stack);
        r.cached = true;
        (r, true)
    } else {
        let url = validate_git_url(source)?;
        let temp_slug = slug_from_source(&url, "", Path::new("."));
        let (dest, commit) = clone_into_cache(vault, &temp_slug, &url)?;
        let mut r = inspect_dir(&dest, &url, &commit, default_stack);
        if r.slug != temp_slug {
            let final_dest = cache_dir(vault, &r.slug);
            let _ = fs::remove_dir_all(&final_dest);
            let _ = fs::rename(&dest, &final_dest);
        }
        r.cached = true;
        (r, true)
    };

    if let Some(prev) = existing.iter().find(|x| x.slug == res.slug) {
        res.pinned = prev.pinned;
        if default_stack.trim().is_empty() && !prev.stack.is_empty() {
            res.stack = prev.stack.clone();
        }
    }
    res.cached = is_cached;
    write_resource_no_snapshot(vault, res)
}

/// Ingest a single URL/folder or an entire pasted list of URLs into the Engineering Hub.
pub fn ingest_sources(vault: &Path, raw_input: &str, default_stack: &str) -> HubIngestResult {
    memory::ensure_gitignore(vault);
    let (sources, mut failed) = extract_sources(raw_input);
    let mut imported = vec![];
    for src in sources {
        match ingest_one(vault, &src, default_stack) {
            Ok(res) => imported.push(res),
            Err(reason) => failed.push(HubIngestFailure { source: src, reason }),
        }
    }
    if !imported.is_empty() && vault.join(".git").exists() {
        let _ = crate::git::snapshot(vault, &format!("hub: ingest {} resource(s)", imported.len()));
    }
    HubIngestResult { imported, failed }
}

/// Re-sync a Hub resource from its upstream repository URL or local folder while preserving user stack/pinned/tags.
pub fn sync_resource(vault: &Path, slug: &str) -> Result<HubResource, String> {
    let existing = scan(vault)
        .into_iter()
        .find(|r| r.slug == slug.trim())
        .ok_or_else(|| format!("no hub resource named \"{}\"", slug.trim()))?;
    if existing.repo.trim().is_empty() {
        return Err("this resource has no repository URL or folder path to sync from".into());
    }
    let mut updated = ingest_one(vault, &existing.repo, &existing.stack)?;
    updated.pinned = existing.pinned;
    for t in existing.tags {
        if !updated.tags.iter().any(|x| x.eq_ignore_ascii_case(&t)) {
            updated.tags.push(t);
        }
    }
    let saved = save_resource(vault, updated)?;
    Ok(saved)
}

/// Read one specific indexed sub-item file from the local cache or source folder with path containment enforced.
pub fn read_subitem(vault: &Path, slug: &str, item_query: &str) -> Result<(SubItem, String), String> {
    let res = scan(vault)
        .into_iter()
        .find(|r| r.slug.eq_ignore_ascii_case(slug.trim()))
        .ok_or_else(|| format!("no hub resource named \"{}\"", slug.trim()))?;
    if res.subitems.is_empty() {
        return Err(format!("\"{}\" has no indexed sub-items", res.name));
    }
    let q = item_query.trim().to_lowercase();
    let matched = res
        .subitems
        .iter()
        .find(|s| s.name.eq_ignore_ascii_case(&q) || s.title.eq_ignore_ascii_case(&q))
        .or_else(|| {
            res.subitems
                .iter()
                .find(|s| s.name.to_lowercase().contains(&q) || s.title.to_lowercase().contains(&q))
        })
        .cloned()
        .ok_or_else(|| format!("no sub-item matching \"{item_query}\" in \"{}\"", res.name))?;

    let base_dir = if cache_dir(vault, &res.slug).is_dir() {
        cache_dir(vault, &res.slug)
    } else if !res.repo.is_empty() && Path::new(&res.repo).is_dir() {
        PathBuf::from(&res.repo)
    } else {
        return Err(format!(
            "local cache for \"{}\" is missing — run Sync on this resource in paperRock Hub",
            res.name
        ));
    };

    let rel = Path::new(&matched.rel_path);
    if rel.is_absolute()
        || rel
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::RootDir | std::path::Component::Prefix(_)))
    {
        return Err("invalid sub-item path".into());
    }
    let root_canon = fs::canonicalize(&base_dir).map_err(|e| e.to_string())?;
    let target_canon = fs::canonicalize(base_dir.join(rel)).map_err(|_| format!("sub-item file \"{}\" not found in cache", matched.rel_path))?;
    if !target_canon.starts_with(&root_canon) || !target_canon.is_file() {
        return Err("sub-item path escapes cached repository".into());
    }

    let raw = fs::read_to_string(&target_canon).map_err(|e| e.to_string())?;
    Ok((matched, memory::clip(&raw, MAX_SUBITEM_CHARS)))
}

/// Search across Engineering Hub manifests and all indexed sub-items on demand.
pub fn search(
    vault: &Path,
    query: &str,
    stack: Option<&str>,
    kind: Option<&str>,
    limit: usize,
) -> Vec<HubSearchHit> {
    let q_tokens: Vec<String> = query
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
        .map(|s| s.trim().to_lowercase())
        .filter(|s| s.chars().count() >= 2)
        .collect();
    let stack_f = stack.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
    let kind_f = kind.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());

    let mut hits: Vec<HubSearchHit> = vec![];
    for res in scan(vault) {
        if stack_f.as_ref().is_some_and(|sf| !res.stack.to_lowercase().contains(sf)) {
            continue;
        }
        if kind_f.as_ref().is_some_and(|kf| res.kind.to_lowercase() != *kf) {
            continue;
        }
        if q_tokens.is_empty() {
            hits.push(HubSearchHit {
                resource_slug: res.slug,
                resource_name: res.name,
                kind: res.kind,
                stack: res.stack,
                description: res.description,
                matched_subitem: None,
                score: if res.pinned { 10 } else { 1 },
            });
            continue;
        }

        let res_hay = format!(
            "{} {} {} {} {}",
            res.slug.to_lowercase(),
            res.name.to_lowercase(),
            res.description.to_lowercase(),
            res.stack.to_lowercase(),
            res.tags.join(" ").to_lowercase()
        );
        let res_score = q_tokens.iter().filter(|t| res_hay.contains(t.as_str())).count() * 2;
        if res_score > 0 {
            hits.push(HubSearchHit {
                resource_slug: res.slug.clone(),
                resource_name: res.name.clone(),
                kind: res.kind.clone(),
                stack: res.stack.clone(),
                description: res.description.clone(),
                matched_subitem: None,
                score: res_score + usize::from(res.pinned),
            });
        }

        let mut sub_hits: Vec<(usize, SubItem)> = vec![];
        for sub in &res.subitems {
            let sub_hay = format!(
                "{} {} {} {}",
                sub.name.to_lowercase(),
                sub.title.to_lowercase(),
                sub.description.to_lowercase(),
                sub.tags.join(" ").to_lowercase()
            );
            let s_score: usize = q_tokens
                .iter()
                .map(|t| {
                    if sub.name.to_lowercase().contains(t.as_str()) {
                        4
                    } else if sub_hay.contains(t.as_str()) {
                        2
                    } else {
                        0
                    }
                })
                .sum();
            if s_score > 0 {
                sub_hits.push((s_score + res_score / 2, sub.clone()));
            }
        }
        sub_hits.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.name.cmp(&b.1.name)));
        for (sc, sub) in sub_hits.into_iter().take(4) {
            hits.push(HubSearchHit {
                resource_slug: res.slug.clone(),
                resource_name: res.name.clone(),
                kind: res.kind.clone(),
                stack: res.stack.clone(),
                description: if sub.description.is_empty() {
                    res.description.clone()
                } else {
                    sub.description.clone()
                },
                matched_subitem: Some(sub),
                score: sc,
            });
        }
    }

    hits.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then(a.resource_slug.cmp(&b.resource_slug))
            .then(a.matched_subitem.as_ref().map(|s| s.name.as_str()).cmp(&b.matched_subitem.as_ref().map(|s| s.name.as_str())))
    });
    hits.truncate(limit);
    hits
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("paperrock-hub-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn extracts_urls_and_flags_truncated_links_from_video_notes() {
        let raw = r#"
          RESOURCES FROM THIS VIDEO:
          ➡️ Impeccable: [https://github.com/pbakaus/impeccable]
          ➡️ React Bits: [https://github.com/DavidHDev/react-bits]
          ➡️ Hallmark: [https://github.com/Nutlope/hallmark](https://github.com/Nutlope/hallmark)
          ➡️ Awesome DESIGN.md: [https://github.com/VoltAgent/awesome-...]
          ➡️ React Bits dup: https://github.com/DavidHDev/react-bits/tree/main/src
        "#;
        let (urls, failed) = extract_sources(raw);
        assert_eq!(
            urls,
            [
                "https://github.com/pbakaus/impeccable",
                "https://github.com/DavidHDev/react-bits",
                "https://github.com/Nutlope/hallmark",
            ]
        );
        assert_eq!(failed.len(), 1);
        assert!(failed[0].reason.contains("truncated"));
    }

    #[test]
    fn inspects_archetypes_searches_subitems_and_reads_cache_safely() {
        let root = tmp("core");
        let vault = root.join("vault");
        memory::init_vault(&vault).unwrap();

        // 1. Reference pack repo (DESIGN.md systems)
        let ref_repo = root.join("awesome-design-md");
        fs::create_dir_all(ref_repo.join("design-systems/linear")).unwrap();
        fs::create_dir_all(ref_repo.join("design-systems/stripe")).unwrap();
        fs::write(ref_repo.join("README.md"), "# Awesome DESIGN.md\n\nCurated DESIGN.md specs.\n").unwrap();
        fs::write(ref_repo.join("design-systems/linear/DESIGN.md"), "# Linear Design System\n\nDark crisp precision.\n## Tokens\n- bg: #08090a\n").unwrap();
        fs::write(ref_repo.join("design-systems/stripe/DESIGN.md"), "# Stripe Design System\n\nEditorial clarity.\n").unwrap();

        // 2. Component library repo (react-bits style)
        let lib_repo = root.join("react-bits");
        fs::create_dir_all(lib_repo.join("src/components")).unwrap();
        fs::write(lib_repo.join("package.json"), r#"{"name":"react-bits","description":"Animated React UI components","keywords":["react","components","animation"]}"#).unwrap();
        fs::write(lib_repo.join("README.md"), "# React Bits\n\nCopy-paste animated UI components.\n\n```bash\nnpx jsrepo add react-bits\n```\n").unwrap();
        fs::write(lib_repo.join("src/components/SpotlightCard.tsx"), "export function SpotlightCard() { return <div />; }").unwrap();
        fs::write(lib_repo.join("src/components/SplitText.tsx"), "export function SplitText() { return <span />; }").unwrap();
        fs::write(lib_repo.join("src/components/Dock.tsx"), "export function Dock() { return <nav />; }").unwrap();

        // 3. Skill pack repo
        let skill_repo = root.join("impeccable");
        fs::create_dir_all(skill_repo.join("skills/polish")).unwrap();
        fs::write(skill_repo.join("README.md"), "# Impeccable\n\nCraft and critique prompts for UI.\n").unwrap();
        fs::write(skill_repo.join("skills/polish/SKILL.md"), "---\nname: polish\ndescription: Audit hierarchy & spacing\n---\n# Checklist\n- Check contrast\n").unwrap();

        // 4. CLI tool repo
        let tool_repo = root.join("anymachine");
        fs::create_dir_all(&tool_repo).unwrap();
        fs::write(tool_repo.join("package.json"), r#"{"name":"anymachine","description":"Shader & procedural motion generator","bin":{"anymachine":"bin/cli.js"}}"#).unwrap();
        fs::write(tool_repo.join("README.md"), "# AnyMachine\n\nProcedural graphics CLI.\n\n```bash\nnpx anymachine init\n```\n").unwrap();

        let res1 = ingest_sources(&vault, &ref_repo.to_string_lossy(), "Design Studio");
        let res2 = ingest_sources(&vault, &lib_repo.to_string_lossy(), "Design Studio");
        let res3 = ingest_sources(&vault, &skill_repo.to_string_lossy(), "Design Studio");
        let res4 = ingest_sources(&vault, &tool_repo.to_string_lossy(), "");
        assert_eq!(res1.imported[0].kind, "reference");
        assert_eq!(res2.imported[0].kind, "library");
        assert_eq!(res2.imported[0].run_cmd, "npx jsrepo add react-bits");
        assert_eq!(res3.imported[0].kind, "skill");
        assert_eq!(res4.imported[0].kind, "tool");

        let st = stacks(&vault);
        assert_eq!(st[0].name, "Design Studio");
        assert_eq!(st[0].count, 3);
        assert_eq!(st[0].subitem_count, 6);

        // Search finds individual sub-items
        let hits = search(&vault, "spotlight", Some("Design Studio"), None, 10);
        assert_eq!(hits[0].resource_slug, "react-bits");
        assert_eq!(hits[0].matched_subitem.as_ref().unwrap().name, "spotlightcard");

        // Sub-item read returns only that file
        let (sub, content) = read_subitem(&vault, "awesome-design-md", "linear").unwrap();
        assert_eq!(sub.name, "linear");
        assert!(content.contains("#08090a"));

        // Save pinned update + delete moves to _trash
        let mut pinned = scan(&vault).into_iter().find(|r| r.slug == "impeccable").unwrap();
        pinned.pinned = true;
        save_resource(&vault, pinned).unwrap();
        assert_eq!(scan(&vault)[0].slug, "impeccable");

        delete_resource(&vault, "anymachine").unwrap();
        assert!(!note_path(&vault, "anymachine").exists());

        let _ = fs::remove_dir_all(&root);
    }
}
