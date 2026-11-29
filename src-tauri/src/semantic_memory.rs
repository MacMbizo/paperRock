//! Meaning-based recall for the memory vault.
//!
//! Embeddings come from the user's local Ollama only (never a cloud service), are cached in the vault in
//! `_embeddings.json` (git-ignored, rebuildable), and are optional: if Ollama is not available the caller falls
//! back to keyword recall. A cache entry is keyed by content hash, so edits re-embed just that memory.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use crate::ai::Settings;
use crate::memory::{self, Memory, Semantic};

const CACHE_FILE: &str = "_embeddings.json";
/// Interactive tool calls must not hang on a slow model.
const TIMEOUT_SECS: u64 = 12;

#[derive(Serialize, Deserialize, Default, Debug, PartialEq)]
pub struct Cache {
    pub model: String,
    /// slug -> (content hash, vector)
    pub items: HashMap<String, (String, Vec<f32>)>,
}

/// What gets embedded for a memory.
pub fn embed_text(m: &Memory) -> String {
    let mut s = format!("{}. {}.", m.name, m.description);
    if !m.trigger.is_empty() {
        s.push_str(&format!(" Applies {}.", m.trigger));
    }
    s.push(' ');
    s.push_str(&memory::clip(m.body.trim(), 600));
    s
}

fn hash_of(m: &Memory) -> String {
    crate::claude::hash(&embed_text(m))
}

pub fn load_cache(vault: &Path) -> Cache {
    fs::read_to_string(vault.join(CACHE_FILE)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save_cache(vault: &Path, cache: &Cache) {
    memory::ensure_gitignore(vault);
    if let Ok(text) = serde_json::to_string(cache) {
        let tmp = vault.join(format!("{CACHE_FILE}.tmp"));
        if fs::write(&tmp, text).is_ok() {
            let _ = fs::rename(&tmp, vault.join(CACHE_FILE));
        }
    }
}

/// Memories whose vectors are missing or out of date for `model`.
pub fn missing<'a>(cache: &Cache, model: &str, mems: &'a [Memory]) -> Vec<&'a Memory> {
    if cache.model != model {
        return mems.iter().collect();
    }
    mems.iter().filter(|m| cache.items.get(&m.slug).is_none_or(|(h, _)| *h != hash_of(m))).collect()
}

/// Where the app keeps its settings (same folder the Tauri app uses).
pub fn app_config_dir() -> Option<PathBuf> {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).or_else(|| std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from)).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("com.paperrock.app"))
}

/// The user's embedding settings, but only if they point at a local Ollama.
pub fn local_embed_settings(config_dir: &Path) -> Option<Settings> {
    let s: Settings = serde_json::from_str(&fs::read_to_string(config_dir.join("ai-settings.json")).ok()?).ok()?;
    (s.embed_provider == "ollama" && crate::ai::is_local_url(&s.ollama_url)).then_some(s)
}

/// Vectors for the query and for each candidate memory, embedding only what the cache lacks.
/// Returns `None` on any failure or timeout so the caller can use keyword recall.
pub fn vectors(vault: &Path, settings: &Settings, mems: &[Memory], query: &str) -> Option<Semantic> {
    let mut cache = load_cache(vault);
    if cache.model != settings.embed_model {
        cache = Cache { model: settings.embed_model.clone(), items: HashMap::new() };
    }
    let todo: Vec<Memory> = missing(&cache, &settings.embed_model, mems).into_iter().cloned().collect();
    let mut inputs = vec![query.to_string()];
    inputs.extend(todo.iter().map(embed_text));

    let (tx, rx) = std::sync::mpsc::channel();
    let s = settings.clone();
    std::thread::spawn(move || {
        let _ = tx.send(tauri::async_runtime::block_on(crate::embed::embed(&s, None, &inputs)));
    });
    let mut vecs = rx.recv_timeout(std::time::Duration::from_secs(TIMEOUT_SECS)).ok()?.ok()?;
    if vecs.len() != 1 + todo.len() {
        return None;
    }
    let query_vec = vecs.remove(0);
    for (m, v) in todo.iter().zip(vecs) {
        cache.items.insert(m.slug.clone(), (hash_of(m), v));
    }
    let vecs = mems.iter().filter_map(|m| cache.items.get(&m.slug).map(|(_, v)| (m.slug.clone(), v.clone()))).collect();
    if !todo.is_empty() {
        // forget vectors of memories that no longer exist anywhere in the vault, then persist
        let live: std::collections::HashSet<String> = memory::scan(vault).into_iter().map(|m| m.slug).collect();
        cache.items.retain(|slug, _| live.contains(slug) || todo.iter().any(|t| &t.slug == slug));
        save_cache(vault, &cache);
    }
    Some(Semantic { query: query_vec, vecs })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem(slug: &str, body: &str) -> Memory {
        Memory {
            slug: slug.into(),
            name: slug.into(),
            description: format!("About {slug}"),
            mtype: "lesson".into(),
            scope: "global".into(),
            surface: "digest".into(),
            share: "any".into(),
            confidence: "medium".into(),
            source: String::new(),
            origin: String::new(),
            created: String::new(),
            last_confirmed: String::new(),
            expires: String::new(),
            tags: vec![],
            updates: String::new(),
            trigger: String::new(),
            status: String::new(),
            review_on: String::new(),
            linked: vec![],
            nudge: String::new(),
            cue: String::new(),
            file_globs: vec![],
            body: body.into(),
        }
    }

    #[test]
    fn only_changed_or_new_memories_need_embedding() {
        let a = mem("a", "one");
        let b = mem("b", "two");
        let mut cache = Cache { model: "m".into(), items: HashMap::new() };
        cache.items.insert("a".into(), (hash_of(&a), vec![1.0]));
        cache.items.insert("b".into(), ("stale-hash".into(), vec![1.0]));
        let mems = vec![a.clone(), b.clone(), mem("c", "three")];
        let todo: Vec<&str> = missing(&cache, "m", &mems).iter().map(|m| m.slug.as_str()).collect();
        assert_eq!(todo, ["b", "c"]);
        assert_eq!(missing(&cache, "other-model", &mems).len(), 3, "a different embedding model invalidates everything");
    }

    #[test]
    fn embed_text_carries_name_trigger_and_a_clipped_body() {
        let mut m = mem("check-types", &"x".repeat(2000));
        m.trigger = "when editing TypeScript".into();
        let t = embed_text(&m);
        assert!(t.starts_with("check-types. About check-types.") && t.contains("Applies when editing TypeScript."));
        assert!(t.len() < 750);
    }

    #[test]
    fn only_a_local_ollama_setup_enables_semantic_recall() {
        let d = std::env::temp_dir().join(format!("paperrock-sem-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        assert!(local_embed_settings(&d).is_none(), "no settings file");
        let write = |json: &str| fs::write(d.join("ai-settings.json"), json).unwrap();
        write(r#"{"embed_provider":"ollama","ollama_url":"http://localhost:11434","embed_model":"nomic-embed-text"}"#);
        assert_eq!(local_embed_settings(&d).unwrap().embed_model, "nomic-embed-text");
        write(r#"{"embed_provider":"openai","openai_url":"https://api.openai.com/v1"}"#);
        assert!(local_embed_settings(&d).is_none(), "never send memories to a cloud embedding service");
        write(r#"{"embed_provider":"gemini","embed_model":"gemini-embedding-001"}"#);
        assert!(local_embed_settings(&d).is_none(), "never send memories to Gemini embeddings");
        write(r#"{"embed_provider":"ollama","ollama_url":"http://192.168.1.50:11434"}"#);
        assert!(local_embed_settings(&d).is_none(), "a remote Ollama is not this machine");
        write("not json");
        assert!(local_embed_settings(&d).is_none());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn the_cache_round_trips_and_stays_out_of_git() {
        let d = std::env::temp_dir().join(format!("paperrock-sem2-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        assert_eq!(load_cache(&d), Cache::default());
        let mut c = Cache { model: "m".into(), items: HashMap::new() };
        c.items.insert("a".into(), ("h".into(), vec![0.5, 0.25]));
        save_cache(&d, &c);
        assert_eq!(load_cache(&d), c);
        let ignore = fs::read_to_string(d.join(".gitignore")).unwrap();
        assert!(ignore.contains("_embeddings.json") && ignore.contains("_stats.json"));
        let _ = fs::remove_dir_all(&d);
    }

    /// Needs a running Ollama with nomic-embed-text: `cargo test --lib live_embeddings -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_embeddings_rank_by_meaning() {
        let d = std::env::temp_dir().join(format!("paperrock-sem3-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        let mems = vec![
            mem("run-the-type-checker", "Always run tsc before committing TypeScript changes."),
            mem("prefers-dark-theme", "The user likes dark interfaces with a blue accent."),
            mem("meeting-cadence", "Weekly sync on Thursdays."),
        ];
        let s = Settings::default();
        let sem = vectors(&d, &s, &mems, "which compiler checks should I do before I commit").expect("ollama reachable");
        let mut scored: Vec<(String, f32)> = mems.iter().map(|m| (m.slug.clone(), crate::embed::cosine(&sem.query, &sem.vecs[&m.slug]))).collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
        println!("{scored:?}");
        assert_eq!(scored[0].0, "run-the-type-checker");
        let _ = fs::remove_dir_all(&d);
    }
}
