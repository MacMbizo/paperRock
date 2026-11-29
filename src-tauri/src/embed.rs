//! Semantic search: chunk notes, embed them via Ollama, Google Gemini, or an OpenAI-compatible API, rank by cosine similarity.
//! The index is a rebuildable cache (never the source of truth); only changed notes are re-embedded.

use crate::ai::Settings;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub const CHUNK_CHARS: usize = 1200;
const BATCH: usize = 16;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ChunkVec {
    /// start of the chunk text, for result snippets
    pub snippet: String,
    pub vec: Vec<f32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Entry {
    /// hash of the note content this entry was built from
    pub hash: String,
    pub chunks: Vec<ChunkVec>,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct Index {
    /// "ollama", "gemini" or "openai"; with `model` identifies the embedding space (vectors of different models are not comparable)
    pub provider: String,
    pub model: String,
    pub entries: BTreeMap<String, Entry>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Hit {
    pub path: String,
    pub snippet: String,
    pub score: f32,
}

/// Split text into chunks of at most `max` characters, preferring paragraph boundaries.
pub fn chunk_text(text: &str, max: usize) -> Vec<String> {
    let mut chunks: Vec<String> = vec![];
    let mut cur = String::new();
    let flush = |cur: &mut String, chunks: &mut Vec<String>| {
        let t = cur.trim();
        if !t.is_empty() {
            chunks.push(t.to_string());
        }
        cur.clear();
    };
    for para in text.split("\n\n") {
        let para = para.trim();
        if para.is_empty() {
            continue;
        }
        if para.chars().count() > max {
            flush(&mut cur, &mut chunks);
            // a single huge paragraph: cut on whitespace near the limit
            let mut piece = String::new();
            for word in para.split_whitespace() {
                if piece.chars().count() + word.chars().count() + 1 > max && !piece.is_empty() {
                    chunks.push(std::mem::take(&mut piece));
                }
                if !piece.is_empty() {
                    piece.push(' ');
                }
                piece.push_str(word);
            }
            if !piece.is_empty() {
                chunks.push(piece);
            }
            continue;
        }
        if cur.chars().count() + para.chars().count() + 2 > max {
            flush(&mut cur, &mut chunks);
        }
        if !cur.is_empty() {
            cur.push_str("\n\n");
        }
        cur.push_str(para);
    }
    flush(&mut cur, &mut chunks);
    chunks
}

pub fn cosine(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let (mut dot, mut na, mut nb) = (0.0f32, 0.0f32, 0.0f32);
    for (x, y) in a.iter().zip(b) {
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    if na == 0.0 || nb == 0.0 {
        0.0
    } else {
        dot / (na.sqrt() * nb.sqrt())
    }
}

/// Best-matching chunk per note, highest score first.
pub fn rank(index: &Index, query: &[f32], k: usize) -> Vec<Hit> {
    let mut hits: Vec<Hit> = index
        .entries
        .iter()
        .filter_map(|(path, e)| {
            e.chunks
                .iter()
                .map(|c| (cosine(&c.vec, query), c))
                .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal))
                .map(|(score, c)| Hit { path: path.clone(), snippet: c.snippet.clone(), score })
        })
        .collect();
    hits.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal).then(a.path.cmp(&b.path)));
    hits.truncate(k);
    hits
}

/// Which notes need (re-)embedding and which index entries are stale. `notes` are `(path, content hash)`.
/// If the embedding model changed, everything is rebuilt.
pub fn plan(index: &Index, provider: &str, model: &str, notes: &[(String, String)]) -> (Vec<String>, Vec<String>) {
    let same_space = index.provider == provider && index.model == model;
    let todo = notes
        .iter()
        .filter(|(p, h)| !same_space || index.entries.get(p).is_none_or(|e| e.hash != *h))
        .map(|(p, _)| p.clone())
        .collect();
    let removed = index.entries.keys().filter(|k| !notes.iter().any(|(p, _)| p == *k)).cloned().collect();
    (todo, removed)
}

pub fn snippet(chunk: &str) -> String {
    chunk.chars().take(160).collect::<String>().replace(['\n', '\r'], " ")
}

pub fn embed_body(provider: &str, model: &str, inputs: &[String]) -> Value {
    if provider == "gemini" {
        let id = crate::ai::gemini_model_id(model);
        let full_model = format!("models/{id}");
        let requests: Vec<Value> = inputs
            .iter()
            .map(|text| {
                json!({
                    "model": full_model,
                    "content": { "parts": [{ "text": text }] }
                })
            })
            .collect();
        return json!({ "requests": requests });
    }
    json!({"model": model, "input": inputs})
}

pub fn parse_embeddings(provider: &str, resp: &Value, expected: usize) -> Result<Vec<Vec<f32>>, String> {
    if let Some(err) = resp.get("error") {
        let msg = err.get("message").and_then(|m| m.as_str()).or_else(|| err.as_str()).unwrap_or("unknown");
        return Err(format!("embedding error: {msg}"));
    }
    let to_vec = |v: &Value| -> Option<Vec<f32>> { v.as_array()?.iter().map(|x| x.as_f64().map(|f| f as f32)).collect() };
    let out: Vec<Vec<f32>> = if provider == "ollama" {
        resp.get("embeddings").and_then(|e| e.as_array()).ok_or("no embeddings in Ollama response")?.iter().filter_map(to_vec).collect()
    } else if provider == "gemini" {
        resp.get("embeddings")
            .and_then(|e| e.as_array())
            .ok_or("no embeddings in Gemini response")?
            .iter()
            .filter_map(|e| e.get("values").and_then(to_vec))
            .collect()
    } else {
        let mut data: Vec<&Value> = resp.get("data").and_then(|d| d.as_array()).ok_or("no data in embeddings response")?.iter().collect();
        data.sort_by_key(|d| d.get("index").and_then(|i| i.as_u64()).unwrap_or(0));
        data.iter().filter_map(|d| d.get("embedding").and_then(to_vec)).collect()
    };
    if out.len() != expected {
        return Err(format!("expected {expected} embeddings, got {}", out.len()));
    }
    Ok(out)
}

pub async fn embed(settings: &Settings, api_key: Option<String>, inputs: &[String]) -> Result<Vec<Vec<f32>>, String> {
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(120)).build().map_err(|e| e.to_string())?;
    let mut all = Vec::with_capacity(inputs.len());
    for batch in inputs.chunks(BATCH) {
        let body = embed_body(&settings.embed_provider, &settings.embed_model, batch);
        let resp: Value = if settings.embed_provider == "ollama" {
            client.post(format!("{}/api/embed", settings.ollama_url.trim_end_matches('/'))).json(&body).send().await
        } else if settings.embed_provider == "gemini" {
            let key = api_key.clone().ok_or("no Gemini API key set (open AI settings)")?;
            let model_id = crate::ai::gemini_model_id(&settings.embed_model);
            if model_id.is_empty() {
                return Err("no Gemini embedding model selected (open AI settings)".into());
            }
            client
                .post(format!("https://generativelanguage.googleapis.com/v1beta/models/{model_id}:batchEmbedContents"))
                .header("x-goog-api-key", key)
                .json(&body)
                .send()
                .await
        } else {
            let key = api_key.clone().ok_or("no API key set for the OpenAI-compatible service (open AI settings)")?;
            client.post(format!("{}/embeddings", settings.openai_url.trim_end_matches('/'))).bearer_auth(key).json(&body).send().await
        }
        .map_err(|e| format!("could not reach the embedding service: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;
        all.extend(parse_embeddings(&settings.embed_provider, &resp, batch.len())?);
    }
    Ok(all)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(hash: &str, vecs: &[&[f32]]) -> Entry {
        Entry { hash: hash.into(), chunks: vecs.iter().map(|v| ChunkVec { snippet: format!("s{:?}", v), vec: v.to_vec() }).collect() }
    }

    #[test]
    fn chunks_on_paragraphs_within_the_limit() {
        let c = chunk_text("aaa\n\nbbb\n\nccc", 8);
        assert_eq!(c, ["aaa\n\nbbb", "ccc"]);
        assert_eq!(chunk_text("one\n\ntwo", 100), ["one\n\ntwo"]);
        assert!(chunk_text("  \n\n  ", 10).is_empty());
    }

    #[test]
    fn splits_oversized_paragraphs_on_words_and_never_loses_text() {
        let text = "word ".repeat(100);
        let c = chunk_text(&text, 50);
        assert!(c.len() > 5 && c.iter().all(|x| x.chars().count() <= 50));
        assert_eq!(c.join(" ").split_whitespace().count(), 100);
        // a single word longer than the limit is kept whole rather than dropped
        assert_eq!(chunk_text(&"x".repeat(80), 50), ["x".repeat(80)]);
    }

    #[test]
    fn cosine_handles_edge_cases() {
        assert!((cosine(&[1.0, 0.0], &[1.0, 0.0]) - 1.0).abs() < 1e-6);
        assert!(cosine(&[1.0, 0.0], &[0.0, 1.0]).abs() < 1e-6);
        assert!((cosine(&[1.0, 1.0], &[-1.0, -1.0]) + 1.0).abs() < 1e-6);
        assert_eq!(cosine(&[1.0], &[1.0, 2.0]), 0.0);
        assert_eq!(cosine(&[0.0, 0.0], &[1.0, 0.0]), 0.0);
        assert_eq!(cosine(&[], &[]), 0.0);
    }

    #[test]
    fn ranks_by_best_chunk_per_note() {
        let mut idx = Index::default();
        idx.entries.insert("a.md".into(), entry("h", &[&[0.0, 1.0], &[1.0, 0.1]]));
        idx.entries.insert("b.md".into(), entry("h", &[&[0.7, 0.7]]));
        idx.entries.insert("c.md".into(), entry("h", &[&[0.0, 1.0]]));
        let hits = rank(&idx, &[1.0, 0.0], 2);
        assert_eq!(hits.iter().map(|h| h.path.as_str()).collect::<Vec<_>>(), ["a.md", "b.md"]);
        assert!(hits[0].score > hits[1].score);
        assert!(hits[0].snippet.contains("1.0")); // the winning chunk, not the first
        assert!(rank(&Index::default(), &[1.0], 5).is_empty());
    }

    #[test]
    fn plans_incremental_updates() {
        let mut idx = Index { provider: "ollama".into(), model: "m".into(), ..Default::default() };
        idx.entries.insert("same.md".into(), entry("h1", &[&[1.0]]));
        idx.entries.insert("changed.md".into(), entry("old", &[&[1.0]]));
        idx.entries.insert("gone.md".into(), entry("h", &[&[1.0]]));
        let notes = vec![("same.md".to_string(), "h1".to_string()), ("changed.md".into(), "new".into()), ("fresh.md".into(), "x".into())];
        let (todo, removed) = plan(&idx, "ollama", "m", &notes);
        assert_eq!(todo, ["changed.md", "fresh.md"]);
        assert_eq!(removed, ["gone.md"]);
        // different model = different vector space: rebuild everything
        let (todo, _) = plan(&idx, "ollama", "other-model", &notes);
        assert_eq!(todo.len(), 3);
        let (todo, _) = plan(&idx, "openai", "m", &notes);
        assert_eq!(todo.len(), 3);
        let (todo, _) = plan(&idx, "gemini", "m", &notes);
        assert_eq!(todo.len(), 3);
    }

    #[test]
    fn builds_gemini_batch_embed_body_and_parses_response() {
        let inputs = vec!["hello".to_string(), "world".to_string()];
        let b1 = embed_body("gemini", "gemini-embedding-001", &inputs);
        let b2 = embed_body("gemini", "models/gemini-embedding-001", &inputs);
        assert_eq!(b1, b2);
        assert_eq!(b1["requests"][0]["model"], "models/gemini-embedding-001");
        assert_eq!(b1["requests"][0]["content"]["parts"][0]["text"], "hello");
        assert_eq!(b1["requests"][1]["content"]["parts"][0]["text"], "world");

        let g = json!({"embeddings": [{"values": [0.1, 0.2]}, {"values": [0.3, 0.4]}]});
        assert_eq!(parse_embeddings("gemini", &g, 2).unwrap(), vec![vec![0.1, 0.2], vec![0.3, 0.4]]);
        assert!(parse_embeddings("gemini", &g, 3).unwrap_err().contains("expected 3"));
        assert!(parse_embeddings("gemini", &json!({"error": {"message": "API key not valid"}}), 1).unwrap_err().contains("API key not valid"));
        assert!(parse_embeddings("gemini", &json!({}), 1).unwrap_err().contains("no embeddings in Gemini response"));
    }

    #[test]
    fn parses_both_embedding_response_shapes() {
        let o = json!({"embeddings": [[1.0, 2.0], [3.0, 4.0]]});
        assert_eq!(parse_embeddings("ollama", &o, 2).unwrap(), vec![vec![1.0, 2.0], vec![3.0, 4.0]]);
        // OpenAI-style data may come back out of order
        let a = json!({"data": [{"index": 1, "embedding": [3.0]}, {"index": 0, "embedding": [1.0]}]});
        assert_eq!(parse_embeddings("openai", &a, 2).unwrap(), vec![vec![1.0], vec![3.0]]);
        assert!(parse_embeddings("openai", &a, 3).unwrap_err().contains("expected 3"));
        assert!(parse_embeddings("ollama", &json!({"error": "model not found"}), 1).unwrap_err().contains("not found"));
        assert!(parse_embeddings("openai", &json!({"error": {"message": "bad key"}}), 1).unwrap_err().contains("bad key"));
        assert!(parse_embeddings("ollama", &json!({}), 1).is_err());
    }

    #[test]
    fn snippets_are_single_line_and_short() {
        let s = snippet(&format!("line1\nline2 {}", "x".repeat(300)));
        assert!(!s.contains('\n') && s.chars().count() == 160);
    }

    #[test]
    fn index_survives_a_json_round_trip() {
        let mut idx = Index { provider: "ollama".into(), model: "m".into(), ..Default::default() };
        idx.entries.insert("a.md".into(), entry("h", &[&[0.25, -1.5]]));
        let back: Index = serde_json::from_str(&serde_json::to_string(&idx).unwrap()).unwrap();
        assert_eq!(back.entries, idx.entries);
        assert_eq!((back.provider.as_str(), back.model.as_str()), ("ollama", "m"));
    }
}
