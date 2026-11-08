//! Export of agents and skills into a Claude Code config folder (`~/.claude`).
//!
//! Safety rules: names are validated (no path tricks), nothing is ever deleted, and a manifest of
//! content hashes records which files paperRock wrote, so a file edited elsewhere is reported as
//! "not managed" and the UI can refuse to overwrite it by default.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, PartialEq)]
pub struct Existing {
    pub content: String,
    /// true when the file is exactly what paperRock last wrote
    pub managed: bool,
}

#[derive(Serialize, Deserialize, Default)]
struct Manifest(BTreeMap<String, String>);

/// FNV-1a 64-bit. Stable across Rust versions (unlike `DefaultHasher`), which matters for a file on disk.
pub fn hash(s: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

pub fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// `agents/<name>.md` or `skills/<name>/SKILL.md` under `base`; rejects anything else.
pub fn target(base: &Path, kind: &str, name: &str) -> Result<PathBuf, String> {
    if !valid_name(name) {
        return Err(format!("invalid name \"{name}\" (use lowercase letters, digits and hyphens)"));
    }
    match kind {
        "agents" => Ok(base.join("agents").join(format!("{name}.md"))),
        "skills" => Ok(base.join("skills").join(name).join("SKILL.md")),
        _ => Err("unknown kind".into()),
    }
}

fn load(manifest: &Path) -> Manifest {
    fs::read_to_string(manifest).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn key(kind: &str, name: &str) -> String {
    format!("{kind}/{name}")
}

pub fn read(base: &Path, manifest: &Path, kind: &str, name: &str) -> Result<Option<Existing>, String> {
    let path = target(base, kind, name)?;
    let Ok(content) = fs::read_to_string(&path) else { return Ok(None) };
    let managed = load(manifest).0.get(&key(kind, name)).is_some_and(|h| *h == hash(&content));
    Ok(Some(Existing { content, managed }))
}

pub fn write(base: &Path, manifest: &Path, kind: &str, name: &str, content: &str) -> Result<PathBuf, String> {
    let path = target(base, kind, name)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("md.tmp");
    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    let mut m = load(manifest);
    m.0.insert(key(kind, name), hash(content));
    if let Some(dir) = manifest.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(manifest, serde_json::to_string_pretty(&m).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("paperrock-claude-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn names_are_restricted_to_safe_characters() {
        assert!(valid_name("code-reviewer-2"));
        for bad in ["", "../x", "a/b", "A", "a b", "a.md", "x\\y", &"a".repeat(65)] {
            assert!(!valid_name(bad), "{bad}");
        }
        let b = Path::new("/base");
        assert!(target(b, "agents", "../evil").is_err());
        assert!(target(b, "hooks", "ok").is_err());
        assert_eq!(target(b, "agents", "rev").unwrap(), b.join("agents").join("rev.md"));
        assert_eq!(target(b, "skills", "pdf").unwrap(), b.join("skills").join("pdf").join("SKILL.md"));
    }

    #[test]
    fn hash_is_stable_and_content_sensitive() {
        assert_eq!(hash("a"), "af63dc4c8601ec8c");
        assert_ne!(hash("a"), hash("b"));
    }

    #[test]
    fn write_then_read_tracks_whether_we_own_the_file() {
        let d = tmp("rw");
        let (base, man) = (d.join(".claude"), d.join("cfg").join("m.json"));
        assert_eq!(read(&base, &man, "agents", "rev").unwrap(), None);

        write(&base, &man, "agents", "rev", "v1").unwrap();
        assert_eq!(read(&base, &man, "agents", "rev").unwrap(), Some(Existing { content: "v1".into(), managed: true }));

        write(&base, &man, "skills", "pdf", "s").unwrap();
        assert!(base.join("skills").join("pdf").join("SKILL.md").is_file());

        // edited elsewhere -> no longer managed
        fs::write(base.join("agents").join("rev.md"), "hand edited").unwrap();
        assert_eq!(read(&base, &man, "agents", "rev").unwrap().unwrap().managed, false);

        // a file paperRock never wrote is not managed either
        fs::write(base.join("agents").join("other.md"), "x").unwrap();
        assert_eq!(read(&base, &man, "agents", "other").unwrap().unwrap().managed, false);

        // unrelated manifest entries survive further writes
        write(&base, &man, "agents", "rev", "v2").unwrap();
        assert!(read(&base, &man, "skills", "pdf").unwrap().unwrap().managed);
        assert!(!base.join("agents").join("rev.md.tmp").exists());
        let _ = fs::remove_dir_all(&d);
    }
}
