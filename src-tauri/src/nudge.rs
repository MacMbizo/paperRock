//! Real-time contextual matching and anti-Clippy budgeting for ambient memory cues and workspace skills.
//!
//! Pure matching/budgeting logic is separated from disk cooldown persistence (`_nudges.json`) so everything can
//! be unit tested offline without side effects.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

use crate::{library, memory, semantic_memory};

const COOLDOWN_FILE: &str = "_nudges.json";
const SESSION_TTL_SECS: u64 = 7 * 86400;
const ACTIVITY_LIMIT: usize = 40;
const SEMANTIC_THRESHOLD: f32 = 0.62;
const MAX_APPLY_PER_TURN: usize = 2;
const MAX_VISIBLE_PER_TURN: usize = 1;
const MAX_PRIVATE_PER_TURN: usize = 1;

const TWO_LETTER_TECH: &[&str] = &["ui", "ux", "db", "pr", "ci", "ts", "js", "md", "ai", "go", "os"];
const STOPWORDS: &[&str] = &[
    "the", "and", "for", "with", "this", "that", "from", "have", "want", "need", "make", "can", "you", "please",
    "how", "what", "let", "about", "into", "some", "when", "your", "just", "use", "using", "not", "but", "are",
    "was", "will", "should", "could", "would",
];
const GENERIC_SKILL_WORDS: &[&str] = &["my", "the", "skill", "skills", "agent", "agents", "helper", "tool", "tools", "check", "checker"];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Match {
    /// "memory:<slug>" or "skill:<name>"
    pub id: String,
    /// "memory" | "skill"
    pub source: String,
    pub name: String,
    /// "apply" | "whisper" | "coach" | "guardrail" | "private"
    pub mode: String,
    pub cue: String,
    pub matched_by: String,
    pub score: f32,
}

#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct MatchResult {
    pub llm: Vec<Match>,
    pub private: Vec<Match>,
    pub context: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ActivityEntry {
    pub ts: u64,
    pub id: String,
    pub name: String,
    pub source: String,
    pub mode: String,
    pub cue: String,
    pub matched_by: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub feedback: String,
}

#[derive(Serialize, Deserialize, Default, Debug)]
struct SessionState {
    updated: u64,
    shown: HashMap<String, u64>,
}

#[derive(Serialize, Deserialize, Default, Debug)]
struct CooldownStore {
    sessions: HashMap<String, SessionState>,
    #[serde(default)]
    history: Vec<ActivityEntry>,
    #[serde(default)]
    snoozed_until: HashMap<String, u64>,
}

fn words_all(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}

pub fn tokens(text: &str) -> HashSet<String> {
    words_all(text)
        .into_iter()
        .filter(|w| {
            let len = w.chars().count();
            (len >= 3 || (len == 2 && TWO_LETTER_TECH.contains(&w.as_str()))) && !STOPWORDS.contains(&w.as_str())
        })
        .map(|w| {
            if w.len() >= 5 && w.ends_with('s') && !w.ends_with("ss") && !w.ends_with("us") && !w.ends_with("is") {
                w[..w.len() - 1].to_string()
            } else {
                w
            }
        })
        .collect()
}

fn contains_phrase(haystack_lower: &str, phrase_lower: &str) -> bool {
    let mut from = 0;
    while let Some(idx) = haystack_lower[from..].find(phrase_lower) {
        let start = from + idx;
        let end = start + phrase_lower.len();
        let before_ok = haystack_lower[..start].chars().next_back().is_none_or(|c| !c.is_alphanumeric());
        let after_ok = haystack_lower[end..].chars().next().is_none_or(|c| !c.is_alphanumeric());
        if before_ok && after_ok {
            return true;
        }
        from = end;
    }
    false
}

fn glob_chars(pat: &[char], text: &[char]) -> bool {
    if pat.is_empty() {
        return text.is_empty();
    }
    if pat.len() >= 2 && pat[0] == '*' && pat[1] == '*' {
        let rest_pat = if pat.len() > 2 && pat[2] == '/' { &pat[3..] } else { &pat[2..] };
        for i in 0..=text.len() {
            if glob_chars(rest_pat, &text[i..]) {
                return true;
            }
        }
        return false;
    }
    match pat[0] {
        '*' => {
            if glob_chars(&pat[1..], text) {
                return true;
            }
            !text.is_empty() && text[0] != '/' && glob_chars(pat, &text[1..])
        }
        '?' => !text.is_empty() && text[0] != '/' && glob_chars(&pat[1..], &text[1..]),
        c => !text.is_empty() && text[0] == c && glob_chars(&pat[1..], &text[1..]),
    }
}

/// Case-insensitive file glob (`*`, `?`, `**`). A pattern without `/` matches either the basename or full relative path.
pub fn matches_glob(pattern: &str, path: &str) -> bool {
    let p = pattern.trim().replace('\\', "/").to_lowercase();
    let t = path.trim().replace('\\', "/").to_lowercase();
    if p.is_empty() || t.is_empty() {
        return false;
    }
    let pc: Vec<char> = p.chars().collect();
    if glob_chars(&pc, &t.chars().collect::<Vec<_>>()) {
        return true;
    }
    if !p.contains('/') {
        let base = t.rsplit('/').next().unwrap_or(&t);
        return glob_chars(&pc, &base.chars().collect::<Vec<_>>());
    }
    false
}

/// Match a `file_globs` entry against a tool invocation's file path or shell command.
pub fn matches_tool_event(pattern: &str, tool_name: &str, file_path: Option<&str>, command: Option<&str>) -> bool {
    let p = pattern.trim().to_lowercase();
    if p.is_empty() {
        return false;
    }
    let tool = tool_name.trim().to_lowercase();
    let is_shell = tool.is_empty() || matches!(tool.as_str(), "bash" | "powershell");
    if is_shell {
        if let Some(cmd) = command.map(str::trim).filter(|c| !c.is_empty()) {
            let c = cmd.to_lowercase();
            let hit = match p.as_str() {
                "git-commit" | "commit" => c.contains("git commit"),
                "git-push" | "push" => c.contains("git push"),
                "test" | "tests" => ["npm test", "vitest", "cargo test", "pytest", "jest", "pnpm test", "yarn test"].iter().any(|k| c.contains(k)),
                _ => false,
            };
            if hit {
                return true;
            }
        }
    }
    let is_file_tool = tool.is_empty() || matches!(tool.as_str(), "edit" | "write" | "multiedit" | "notebookedit");
    if is_file_tool {
        if let Some(fp) = file_path.map(str::trim).filter(|f| !f.is_empty()) {
            return matches_glob(pattern, fp);
        }
    }
    false
}

fn extract_try_line(body: &str) -> Option<String> {
    for line in body.lines() {
        let t = line.trim();
        if let Some(rest) = t.strip_prefix("**Try:**").or_else(|| t.strip_prefix("**try:**")) {
            let clean = rest.trim();
            if !clean.is_empty() {
                return Some(memory::clip(clean, 220));
            }
        }
    }
    None
}

enum Audience {
    Llm { mode: String, cue: String, allow_semantic: bool },
    Private { cue: String },
    Skip,
}

fn classify_memory(m: &memory::Memory, local_client: bool) -> Audience {
    let explicit_ai = matches!(m.nudge.as_str(), "apply" | "whisper" | "coach" | "guardrail");
    if m.nudge == "private" || (m.share == "never" && !m.nudge.is_empty()) {
        let cue = if !m.cue.is_empty() { m.cue.clone() } else { extract_try_line(&m.body).unwrap_or_else(|| m.description.clone()) };
        return Audience::Private { cue };
    }
    if explicit_ai && m.share != "never" {
        if !m.cue.is_empty() {
            return Audience::Llm { mode: m.nudge.clone(), cue: m.cue.clone(), allow_semantic: true };
        }
        if !matches!(m.mtype.as_str(), "growth" | "profile") && memory::visible_to(m, local_client) {
            return Audience::Llm { mode: m.nudge.clone(), cue: m.description.clone(), allow_semantic: true };
        }
        return Audience::Skip;
    }
    if m.nudge.is_empty() && m.mtype == "lesson" && !m.trigger.is_empty() && memory::visible_to(m, local_client) {
        return Audience::Llm { mode: "guardrail".into(), cue: m.description.clone(), allow_semantic: false };
    }
    if !local_client && m.share == "local-only" && m.mtype == "growth" && m.status == "focus" && m.nudge.is_empty() {
        let cue = extract_try_line(&m.body).unwrap_or_else(|| m.description.clone());
        return Audience::Private { cue };
    }
    Audience::Skip
}

fn score_trigger_and_keywords(m: &memory::Memory, cue: &str, prompt_lower: &str, prompt_words: &HashSet<String>, prompt_tokens: &HashSet<String>) -> Option<(f32, String)> {
    if !m.trigger.trim().is_empty() {
        let mut best: Option<(f32, String)> = None;
        for part in m.trigger.split([',', ';']).map(str::trim).filter(|s| !s.is_empty()) {
            let p_lower = part.to_lowercase();
            let p_words: Vec<String> = words_all(&p_lower);
            let hit = if p_words.len() == 1 {
                let w = &p_words[0];
                let len = w.chars().count();
                if len >= 2 && prompt_words.contains(w) {
                    Some((if len >= 3 { 1.0 } else { 0.85 }, format!("trigger: {part}")))
                } else {
                    None
                }
            } else if p_lower.chars().count() >= 3 && contains_phrase(prompt_lower, &p_lower) {
                Some((1.0, format!("trigger: {part}")))
            } else {
                let t_toks = tokens(&p_lower);
                let overlap = t_toks.iter().filter(|t| prompt_tokens.contains(*t)).count();
                if overlap >= 2 || (t_toks.len() >= 2 && overlap * 2 >= t_toks.len()) {
                    Some((0.75, format!("trigger: {part}")))
                } else {
                    None
                }
            };
            if let Some((sc, by)) = hit {
                if best.as_ref().is_none_or(|(b, _)| sc > *b) {
                    best = Some((sc, by));
                }
            }
        }
        return best;
    }

    let c_toks = tokens(&format!("{} {} {}", m.name, m.tags.join(" "), cue));
    let overlap = c_toks.iter().filter(|t| prompt_tokens.contains(*t)).count();
    if overlap >= 2 {
        return Some((0.60, "keywords".into()));
    }
    None
}

fn ollama_reachable(ollama_url: &str) -> bool {
    let rest = ollama_url.split("://").nth(1).unwrap_or(ollama_url);
    let host_port = rest.split('/').next().unwrap_or("");
    let addr = if host_port.contains(':') {
        host_port.replace("localhost", "127.0.0.1")
    } else {
        format!("{}:11434", host_port.replace("localhost", "127.0.0.1"))
    };
    let Ok(parsed) = addr.parse::<SocketAddr>() else { return false };
    TcpStream::connect_timeout(&parsed, Duration::from_millis(80)).is_ok()
}

fn semantic_scores(vault: &Path, cands: &[memory::Memory], prompt: &str) -> HashMap<String, f32> {
    let mut out = HashMap::new();
    if cands.is_empty() || prompt.trim().is_empty() {
        return out;
    }
    let Some(dir) = semantic_memory::app_config_dir() else { return out };
    let Some(settings) = semantic_memory::local_embed_settings(&dir) else { return out };
    if !ollama_reachable(&settings.ollama_url) {
        return out;
    }
    let Some(sem) = semantic_memory::vectors(vault, &settings, cands, prompt) else { return out };
    for m in cands {
        if let Some(vec) = sem.vecs.get(&m.slug) {
            let cos = crate::embed::cosine(&sem.query, vec);
            if cos >= SEMANTIC_THRESHOLD {
                out.insert(m.slug.clone(), cos);
            }
        }
    }
    out
}

fn match_library_skills(vault: &Path, workspace: Option<&Path>, prompt_lower: &str, prompt_tokens: &HashSet<String>) -> Vec<Match> {
    let mut out = vec![];
    for item in library::scan_combined(Some(vault), workspace.filter(|w| w.is_dir())) {
        let name_lower = item.name.replace(['-', '_'], " ").to_lowercase();
        let raw_name_words: Vec<String> = words_all(&item.name)
            .into_iter()
            .filter(|w| !GENERIC_SKILL_WORDS.contains(&w.as_str()) && (w.chars().count() >= 3 || TWO_LETTER_TECH.contains(&w.as_str())))
            .collect();
        let name_toks: HashSet<String> = raw_name_words.iter().cloned().collect();
        let desc_toks = tokens(&item.description);
        let mut combined_toks = name_toks.clone();
        combined_toks.extend(desc_toks);

        let name_hits = name_toks.iter().filter(|t| prompt_tokens.contains(*t)).count();
        let total_hits = combined_toks.iter().filter(|t| prompt_tokens.contains(*t)).count();

        let score = if name_lower.chars().count() >= 3 && (contains_phrase(prompt_lower, &name_lower) || contains_phrase(prompt_lower, &item.name.to_lowercase())) {
            Some(0.72)
        } else if name_hits >= 1 && (total_hits >= 2 || name_toks.len() == 1) {
            Some(0.70)
        } else if total_hits >= 2 {
            Some(0.65)
        } else {
            None
        };
        if let Some(sc) = score {
            let kind_label = if item.kind == "skills" { "skill" } else { "agent" };
            let where_label = if item.source == "vault" { "Vault" } else { "Workspace" };
            out.push(Match {
                id: format!("skill:{}", item.name),
                source: "skill".into(),
                name: item.name.clone(),
                mode: "whisper".into(),
                cue: format!("{where_label} {kind_label} `{}` may help: {}", item.name, memory::clip(&item.description, 140)),
                matched_by: format!("skill: {}", item.name),
                score: sc,
            });
        }
    }
    out
}

pub fn match_prompt_candidates(
    vault: &Path,
    workspace: Option<&Path>,
    local_client: bool,
    project: Option<&str>,
    prompt: &str,
    semantic: bool,
) -> (Vec<Match>, Vec<Match>) {
    if prompt.trim().is_empty() {
        return (vec![], vec![]);
    }
    let t = memory::today();
    let prompt_lower = prompt.to_lowercase();
    let prompt_words: HashSet<String> = words_all(&prompt_lower).into_iter().collect();
    let prompt_tokens = tokens(prompt);

    let scoped: Vec<memory::Memory> = memory::scan(vault)
        .into_iter()
        .filter(|m| memory::live(m, &t) && memory::in_scope_or_global(m, project) && !memory::archived_growth(m))
        .collect();

    let mut llm = vec![];
    let mut priv_list = vec![];
    let mut need_semantic: Vec<memory::Memory> = vec![];
    let mut sem_meta: HashMap<String, (Audience, bool)> = HashMap::new();

    for m in scoped {
        let aud = classify_memory(&m, local_client);
        match &aud {
            Audience::Skip => continue,
            Audience::Llm { mode, cue, allow_semantic } => {
                if let Some((score, matched_by)) = score_trigger_and_keywords(&m, cue, &prompt_lower, &prompt_words, &prompt_tokens) {
                    llm.push(Match {
                        id: format!("memory:{}", m.slug),
                        source: "memory".into(),
                        name: m.name.clone(),
                        mode: mode.clone(),
                        cue: cue.clone(),
                        matched_by,
                        score,
                    });
                } else if semantic && *allow_semantic {
                    let is_llm = true;
                    need_semantic.push(m.clone());
                    sem_meta.insert(m.slug.clone(), (aud, is_llm));
                }
            }
            Audience::Private { cue } => {
                if let Some((score, matched_by)) = score_trigger_and_keywords(&m, cue, &prompt_lower, &prompt_words, &prompt_tokens) {
                    priv_list.push(Match {
                        id: format!("memory:{}", m.slug),
                        source: "memory".into(),
                        name: m.name.clone(),
                        mode: "private".into(),
                        cue: cue.clone(),
                        matched_by,
                        score,
                    });
                } else if semantic {
                    need_semantic.push(m.clone());
                    sem_meta.insert(m.slug.clone(), (aud, false));
                }
            }
        }
    }

    if semantic && !need_semantic.is_empty() {
        let scores = semantic_scores(vault, &need_semantic, prompt);
        for m in need_semantic {
            if let Some(cos) = scores.get(&m.slug) {
                if let Some((aud, _)) = sem_meta.remove(&m.slug) {
                    match aud {
                        Audience::Llm { mode, cue, .. } => llm.push(Match {
                            id: format!("memory:{}", m.slug),
                            source: "memory".into(),
                            name: m.name,
                            mode,
                            cue,
                            matched_by: "meaning".into(),
                            score: *cos,
                        }),
                        Audience::Private { cue } => priv_list.push(Match {
                            id: format!("memory:{}", m.slug),
                            source: "memory".into(),
                            name: m.name,
                            mode: "private".into(),
                            cue,
                            matched_by: "meaning".into(),
                            score: *cos,
                        }),
                        Audience::Skip => {}
                    }
                }
            }
        }
    }

    llm.extend(match_library_skills(vault, workspace, &prompt_lower, &prompt_tokens));

    (llm, priv_list)
}

pub fn match_tool_candidates(
    vault: &Path,
    local_client: bool,
    project: Option<&str>,
    tool_name: &str,
    file_path: Option<&str>,
    command: Option<&str>,
) -> (Vec<Match>, Vec<Match>) {
    let t = memory::today();
    let scoped: Vec<memory::Memory> = memory::scan(vault)
        .into_iter()
        .filter(|m| !m.file_globs.is_empty() && memory::live(m, &t) && memory::in_scope_or_global(m, project) && !memory::archived_growth(m))
        .collect();
    let mut llm = vec![];
    let mut priv_list = vec![];

    for m in scoped {
        let Some(hit_pat) = m.file_globs.iter().find(|p| matches_tool_event(p, tool_name, file_path, command)) else {
            continue;
        };
        let matched_by = format!("pattern: {hit_pat}");
        match classify_memory(&m, local_client) {
            Audience::Skip => {}
            Audience::Llm { mode, cue, .. } => llm.push(Match {
                id: format!("memory:{}", m.slug),
                source: "memory".into(),
                name: m.name,
                mode,
                cue,
                matched_by,
                score: 0.95,
            }),
            Audience::Private { cue } => priv_list.push(Match {
                id: format!("memory:{}", m.slug),
                source: "memory".into(),
                name: m.name,
                mode: "private".into(),
                cue,
                matched_by,
                score: 0.95,
            }),
        }
    }

    (llm, priv_list)
}

fn sort_matches(list: &mut [Match]) {
    list.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| (a.source != "memory").cmp(&(b.source != "memory")))
            .then_with(|| a.id.cmp(&b.id))
    });
}

/// Filter previously shown IDs and enforce the anti-Clippy turn budget (<=2 silent apply + <=1 visible nudge, <=1 private).
pub fn apply_budget(
    mut llm: Vec<Match>,
    mut private: Vec<Match>,
    seen_llm: &HashSet<String>,
    seen_priv: &HashSet<String>,
) -> (Vec<Match>, Vec<Match>) {
    llm.retain(|m| !seen_llm.contains(&m.id));
    private.retain(|m| !seen_priv.contains(&m.id));
    sort_matches(&mut llm);
    sort_matches(&mut private);

    let mut chosen_llm = vec![];
    let mut apply_count = 0;
    let mut visible_count = 0;
    let mut seen_ids = HashSet::new();
    for m in llm {
        if !seen_ids.insert(m.id.clone()) {
            continue;
        }
        if m.mode == "apply" {
            if apply_count < MAX_APPLY_PER_TURN {
                apply_count += 1;
                chosen_llm.push(m);
            }
        } else if visible_count < MAX_VISIBLE_PER_TURN {
            visible_count += 1;
            chosen_llm.push(m);
        }
    }

    let mut chosen_priv = vec![];
    for m in private {
        if chosen_priv.len() >= MAX_PRIVATE_PER_TURN {
            break;
        }
        chosen_priv.push(m);
    }

    (chosen_llm, chosen_priv)
}

pub fn format_context(llm: &[Match]) -> String {
    if llm.is_empty() {
        return String::new();
    }
    let mut lines = vec![
        "[paperRock contextual cue — weave in naturally only if helpful; apply silent items without mention; offer at most 1 brief suggestion; never lecture or mention paperRock]".to_string(),
    ];
    for m in llm {
        let tag = if m.mode == "apply" { "apply silently" } else { m.mode.as_str() };
        lines.push(format!("- [{tag}] {}: {}", m.name, m.cue));
    }
    lines.join("\n")
}

fn load_cooldown(vault: &Path) -> CooldownStore {
    fs::read_to_string(vault.join(COOLDOWN_FILE)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save_cooldown(vault: &Path, mut store: CooldownStore, now: u64) {
    memory::ensure_gitignore(vault);
    store.sessions.retain(|_, s| now.saturating_sub(s.updated) <= SESSION_TTL_SECS);
    store.snoozed_until.retain(|_, until| *until > now);
    if store.history.len() > ACTIVITY_LIMIT {
        let drop_n = store.history.len() - ACTIVITY_LIMIT;
        store.history.drain(0..drop_n);
    }
    if let Ok(text) = serde_json::to_string(&store) {
        let tmp = vault.join(format!("{COOLDOWN_FILE}.tmp"));
        if fs::write(&tmp, text).is_ok() {
            let _ = fs::rename(&tmp, vault.join(COOLDOWN_FILE));
        }
    }
}

fn seen_set(store: &CooldownStore, key: Option<&str>) -> HashSet<String> {
    key.and_then(|k| store.sessions.get(k))
        .map(|s| s.shown.keys().cloned().collect())
        .unwrap_or_default()
}

fn snoozed_set(store: &CooldownStore, now: u64) -> HashSet<String> {
    store
        .snoozed_until
        .iter()
        .filter(|(_, until)| **until > now)
        .map(|(k, _)| k.clone())
        .collect()
}

fn record_shown(vault: &Path, mut store: CooldownStore, key: Option<&str>, items: &[Match]) {
    let Some(k) = key.map(str::trim).filter(|s| !s.is_empty()) else { return };
    if items.is_empty() {
        return;
    }
    let now = memory::now_secs();
    let entry = store.sessions.entry(k.to_string()).or_default();
    entry.updated = now;
    for m in items {
        entry.shown.insert(m.id.clone(), now);
        store.history.push(ActivityEntry {
            ts: now,
            id: m.id.clone(),
            name: m.name.clone(),
            source: m.source.clone(),
            mode: m.mode.clone(),
            cue: m.cue.clone(),
            matched_by: m.matched_by.clone(),
            feedback: String::new(),
        });
    }
    save_cooldown(vault, store, now);
}

pub fn recent_activity(vault: &Path) -> Vec<ActivityEntry> {
    load_cooldown(vault).history.into_iter().rev().take(30).collect()
}

pub fn record_feedback(vault: &Path, id: &str, action: &str) -> Result<(), String> {
    let now = memory::now_secs();
    let mut store = load_cooldown(vault);
    let label = match action {
        "helpful" => {
            if let Some(slug) = id.strip_prefix("memory:") {
                let _ = memory::confirm(vault, slug);
            }
            "helpful"
        }
        "noisy" => {
            store.snoozed_until.insert(id.to_string(), now + 7 * 86400);
            "noisy"
        }
        "snooze" => {
            store.snoozed_until.insert(id.to_string(), now + 86400);
            "snoozed"
        }
        "disable" => {
            if let Some(slug) = id.strip_prefix("memory:") {
                if let Some(m) = memory::list_all(vault).saved.into_iter().find(|x| x.slug == slug) {
                    memory::set_cue(vault, slug, "", &m.cue, &m.trigger, m.file_globs)?;
                }
            }
            store.snoozed_until.remove(id);
            "disabled"
        }
        _ => return Err("unknown feedback action".into()),
    };
    for e in &mut store.history {
        if e.id == id {
            e.feedback = label.into();
        }
    }
    save_cooldown(vault, store, now);
    Ok(())
}

pub fn evaluate_prompt(
    vault: &Path,
    workspace: Option<&Path>,
    local_client: bool,
    project: Option<&str>,
    prompt: &str,
    session_id: Option<&str>,
    record_cooldown: bool,
    semantic: bool,
) -> MatchResult {
    let (llm_raw, priv_raw) = match_prompt_candidates(vault, workspace, local_client, project, prompt, semantic);
    let store = load_cooldown(vault);
    let snoozed = snoozed_set(&store, memory::now_secs());
    let mut seen = if record_cooldown { seen_set(&store, session_id) } else { HashSet::new() };
    seen.extend(snoozed.iter().cloned());
    let priv_key = session_id.map(|s| format!("private:{s}"));
    let mut seen_priv = if record_cooldown { seen_set(&store, priv_key.as_deref()) } else { HashSet::new() };
    seen_priv.extend(snoozed);
    let (llm, private) = apply_budget(llm_raw, priv_raw, &seen, &seen_priv);
    if record_cooldown {
        record_shown(vault, store, session_id, &llm);
    }
    let context = format_context(&llm);
    MatchResult { llm, private, context }
}

pub fn evaluate_tool(
    vault: &Path,
    local_client: bool,
    project: Option<&str>,
    tool_name: &str,
    file_path: Option<&str>,
    command: Option<&str>,
    session_id: Option<&str>,
    record_cooldown: bool,
) -> MatchResult {
    let (llm_raw, priv_raw) = match_tool_candidates(vault, local_client, project, tool_name, file_path, command);
    let store = load_cooldown(vault);
    let snoozed = snoozed_set(&store, memory::now_secs());
    let mut seen = if record_cooldown { seen_set(&store, session_id) } else { HashSet::new() };
    seen.extend(snoozed.iter().cloned());
    let priv_key = session_id.map(|s| format!("private:{s}"));
    let mut seen_priv = if record_cooldown { seen_set(&store, priv_key.as_deref()) } else { HashSet::new() };
    seen_priv.extend(snoozed);
    let (llm, private) = apply_budget(llm_raw, priv_raw, &seen, &seen_priv);
    if record_cooldown {
        record_shown(vault, store, session_id, &llm);
    }
    let context = format_context(&llm);
    MatchResult { llm, private, context }
}

pub fn evaluate_whisper(
    vault: &Path,
    project: Option<&str>,
    prompt: &str,
    file_path: Option<&str>,
    command: Option<&str>,
    session_id: Option<&str>,
    record_cooldown: bool,
) -> Option<Match> {
    let mut priv_raw = vec![];
    if !prompt.trim().is_empty() {
        let (_, p) = match_prompt_candidates(vault, None, false, project, prompt, false);
        priv_raw.extend(p);
    }
    if file_path.is_some() || command.is_some() {
        let (_, p) = match_tool_candidates(vault, false, project, "", file_path, command);
        priv_raw.extend(p);
    }
    let store = load_cooldown(vault);
    let snoozed = snoozed_set(&store, memory::now_secs());
    let priv_key = session_id.map(|s| format!("private:{s}"));
    let mut seen_priv = if record_cooldown { seen_set(&store, priv_key.as_deref()) } else { HashSet::new() };
    seen_priv.extend(snoozed);
    let (_, private) = apply_budget(vec![], priv_raw, &HashSet::new(), &seen_priv);
    if record_cooldown {
        record_shown(vault, store, priv_key.as_deref(), &private);
    }
    private.into_iter().next()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("paperrock-nudge-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn vault(name: &str) -> PathBuf {
        let v = tmp(name).join("vault");
        memory::init_vault(&v).unwrap();
        memory::set_mode(&v, "auto").unwrap();
        v
    }

    fn add_mem(v: &Path, name: &str, mtype: &str, share: &str, trigger: &str, cue: &str, nudge: &str, globs: &[&str], body: &str) {
        let mut r = memory::Req {
            name: name.into(),
            description: format!("Desc for {name}"),
            body: body.into(),
            mtype: mtype.into(),
            share: Some(share.into()),
            explicit: true,
            origin: "test".into(),
            force: true,
            trigger: Some(trigger.into()),
            ..Default::default()
        };
        if mtype == "growth" {
            r.tags = vec!["watch-out".into()];
        }
        let outcome = memory::remember(v, r).unwrap();
        let slug = match outcome {
            memory::Outcome::Saved { slug, .. } | memory::Outcome::Queued { slug } | memory::Outcome::Similar { slug } => slug,
        };
        if !nudge.is_empty() || !cue.is_empty() || !globs.is_empty() {
            memory::set_cue(v, &slug, nudge, cue, trigger, globs.iter().map(|s| s.to_string()).collect()).unwrap();
        }
    }

    #[test]
    fn globs_and_command_events_match_cleanly() {
        assert!(matches_glob("*.tsx", "src/components/GrowthView.tsx"));
        assert!(matches_glob("*.CSS", r"C:\Prj\paperRock\src\index.css"));
        assert!(matches_glob("src-tauri/**/*.rs", r"src-tauri\src\nudge.rs"));
        assert!(!matches_glob("*.tsx", "src/lib/growth.ts"));

        assert!(matches_tool_event("git-commit", "Bash", None, Some("git commit -m \"hi\"")));
        assert!(!matches_tool_event("git-commit", "Bash", None, Some("git status")));
        assert!(matches_tool_event("tests", "PowerShell", None, Some("cargo test --lib")));
        assert!(matches_tool_event("*.tsx", "Edit", Some("src/App.tsx"), None));
        assert!(!matches_tool_event("*.tsx", "Bash", Some("src/App.tsx"), Some("echo *.tsx")));
    }

    #[test]
    fn prompt_matches_two_letter_tech_triggers_and_stays_quiet_when_unrelated() {
        let v = vault("prompt");
        add_mem(&v, "UI Craft", "preference", "any", "design, UI, layout, CSS", "Use CSS tokens and check >= 4.5:1 contrast.", "whisper", &[], "Prefers calm UI.");
        add_mem(&v, "Check types", "lesson", "any", "when editing TypeScript files", "Run tsc before finishing.", "", &[], "Run npx tsc -b.");

        let r1 = evaluate_prompt(&v, None, false, None, "Let's rethink the UI layout", None, false, false);
        assert_eq!(r1.llm.len(), 1);
        assert_eq!(r1.llm[0].mode, "whisper");
        assert!(r1.context.contains("Use CSS tokens"));

        let r2 = evaluate_prompt(&v, None, false, None, "Please check my TypeScript files for errors", None, false, false);
        assert_eq!(r2.llm.len(), 1);
        assert_eq!(r2.llm[0].mode, "guardrail");

        let quiet = evaluate_prompt(&v, None, false, None, "What is the weather in Tokyo?", None, false, false);
        assert!(quiet.llm.is_empty() && quiet.context.is_empty());
        let _ = fs::remove_dir_all(v.parent().unwrap());
    }

    #[test]
    fn privacy_keeps_private_and_never_cues_out_of_llm_context() {
        let v = vault("privacy");
        add_mem(&v, "Growth secret", "growth", "local-only", "design", "Private self reflection", "private", &["*.css"], "**Observed:** Private diagnosis.\n\n**Try:** Pause.");
        add_mem(&v, "Never shared", "preference", "never", "design", "Should never reach AI", "whisper", &[], "Secret.");
        add_mem(&v, "Neutral cue", "growth", "local-only", "design", "Consider ui-ux-pro-max.", "whisper", &[], "**Observed:** Raw private reflection that must not leak.");

        let r = evaluate_prompt(&v, None, false, None, "Help with design", None, false, false);
        assert_eq!(r.llm.len(), 1);
        assert_eq!(r.llm[0].cue, "Consider ui-ux-pro-max.");
        assert!(!r.context.contains("Raw private reflection"));
        assert!(!r.context.contains("Private self reflection"));
        assert!(!r.context.contains("Should never reach AI"));
        assert_eq!(r.private.len(), 1);

        let w1 = evaluate_whisper(&v, None, "Help with design", None, None, Some("s1"), true).unwrap();
        assert!(w1.cue == "Private self reflection" || w1.cue == "Should never reach AI");
        let w2 = evaluate_whisper(&v, None, "Help with design", None, None, Some("s1"), true).unwrap();
        assert_ne!(w2.id, w1.id, "shown private whisper cools down per session");
        assert!(evaluate_whisper(&v, None, "Help with design", None, None, Some("s1"), true).is_none(), "all private whispers cooled down for this session");
        let _ = fs::remove_dir_all(v.parent().unwrap());
    }

    #[test]
    fn turn_budget_and_session_cooldown_prevent_nagging() {
        let v = vault("budget");
        for i in 1..=3 {
            add_mem(&v, &format!("Silent {i}"), "preference", "any", "design", &format!("Silent cue {i}"), "apply", &[], "b");
        }
        for i in 1..=2 {
            add_mem(&v, &format!("Visible {i}"), "preference", "any", "design", &format!("Visible cue {i}"), "whisper", &[], "b");
        }

        let first = evaluate_prompt(&v, None, false, None, "Let's talk design", Some("sess-1"), true, false);
        let apply_n = first.llm.iter().filter(|m| m.mode == "apply").count();
        let vis_n = first.llm.iter().filter(|m| m.mode != "apply").count();
        assert_eq!((apply_n, vis_n), (2, 1), "capped at <=2 apply and <=1 visible per turn");

        let second = evaluate_prompt(&v, None, false, None, "More design questions", Some("sess-1"), true, false);
        assert_eq!(second.llm.len(), 2, "remaining 1 apply + 1 visible surface on turn 2, none repeated");
        assert!(second.llm.iter().all(|m| !first.llm.iter().any(|f| f.id == m.id)));

        let third = evaluate_prompt(&v, None, false, None, "Design again", Some("sess-1"), true, false);
        assert!(third.llm.is_empty(), "once shown, all cues cool down for the rest of the session");

        let new_sess = evaluate_prompt(&v, None, false, None, "Design in fresh session", Some("sess-2"), true, false);
        assert_eq!(new_sess.llm.len(), 3, "a new session gets fresh nudges");
        let _ = fs::remove_dir_all(v.parent().unwrap());
    }

    #[test]
    fn workspace_skills_are_auto_suggested_when_relevant() {
        let d = tmp("skills");
        let v = d.join("vault");
        let ws = d.join("ws");
        memory::init_vault(&v).unwrap();
        fs::create_dir_all(ws.join("Skills")).unwrap();
        fs::write(ws.join("Skills/_schema.yaml"), "name: Skills\nexportKind: skills\nfields: []\n").unwrap();
        fs::write(
            ws.join("Skills/ui-ux-pro-max.md"),
            "---\nname: ui-ux-pro-max\ndescription: Design intelligence for layouts, color contrast, and typography\n---\n# UI/UX\n",
        )
        .unwrap();

        let hit = evaluate_prompt(&v, Some(&ws), false, None, "Let's improve the layout and typography", None, false, false);
        assert_eq!(hit.llm.len(), 1);
        assert_eq!(hit.llm[0].id, "skill:ui-ux-pro-max");
        assert_eq!(hit.llm[0].mode, "whisper");

        let miss = evaluate_prompt(&v, Some(&ws), false, None, "How do I rebase a git branch?", None, false, false);
        assert!(miss.llm.is_empty());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn activity_history_and_feedback_snooze_or_disable_cues() {
        let v = vault("activity");
        add_mem(&v, "Design cue", "lesson", "any", "design", "Use clear visual hierarchy.", "coach", &[], "Hierarchy details");
        let hit = evaluate_prompt(&v, None, false, None, "Help with design layout", Some("s-1"), true, false);
        assert_eq!(hit.llm.len(), 1);
        let id = hit.llm[0].id.clone();

        let feed = recent_activity(&v);
        assert_eq!(feed.len(), 1);
        assert_eq!(feed[0].id, id);

        record_feedback(&v, &id, "snooze").unwrap();
        assert_eq!(recent_activity(&v)[0].feedback, "snoozed");
        let blocked = evaluate_prompt(&v, None, false, None, "Help with design layout", Some("s-2"), true, false);
        assert!(blocked.llm.is_empty(), "snoozed cue should stay quiet across sessions");

        record_feedback(&v, &id, "disable").unwrap();
        let saved = memory::list_all(&v).saved;
        let mem = saved.iter().find(|m| format!("memory:{}", m.slug) == id).unwrap();
        assert_eq!(mem.nudge, "");
        assert_eq!(mem.cue, "Use clear visual hierarchy.");
        let _ = fs::remove_dir_all(v.parent().unwrap());
    }
}
