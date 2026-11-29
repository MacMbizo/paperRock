//! Version history for a workspace by shelling out to the `git` CLI.
//! Plain files stay the source of truth: history is an optional extra the user enables with `git init`.

use serde::Serialize;
use std::path::Path;
use std::process::Command;

#[derive(Serialize, Debug, PartialEq)]
pub struct Commit {
    pub hash: String,
    pub short: String,
    /// ISO 8601 author date
    pub date: String,
    pub message: String,
}

#[derive(Serialize, Debug)]
pub struct GitStatus {
    pub available: bool,
    pub is_repo: bool,
}

const SEP: char = '\u{1f}';

#[cfg(windows)]
fn no_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flash from a GUI app
}
#[cfg(not(windows))]
fn no_window(_: &mut Command) {}

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(root).args(args);
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| format!("could not run git: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub fn status(root: &Path) -> GitStatus {
    let available = git(root, &["--version"]).is_ok();
    // only a repository rooted at the workspace counts, not one that merely contains it
    let is_repo = available && root.join(".git").exists();
    GitStatus { available, is_repo }
}

pub fn init(root: &Path) -> Result<(), String> {
    git(root, &["init"]).map(|_| ())
}

/// Commit everything. Returns false when there was nothing to commit.
pub fn snapshot(root: &Path, message: &str) -> Result<bool, String> {
    git(root, &["add", "-A"])?;
    if git(root, &["status", "--porcelain"])?.trim().is_empty() {
        return Ok(false);
    }
    let msg = if message.trim().is_empty() { "Snapshot" } else { message.trim() };
    // fall back to a local identity only when the user has none configured
    let has_identity = git(root, &["config", "user.email"]).map(|s| !s.trim().is_empty()).unwrap_or(false);
    let mut args: Vec<&str> = vec![];
    if !has_identity {
        args.extend(["-c", "user.name=paperRock", "-c", "user.email=paperrock@localhost"]);
    }
    args.extend(["commit", "-m", msg]);
    git(root, &args).map(|_| true)
}

pub fn parse_log(out: &str) -> Vec<Commit> {
    out.lines()
        .filter_map(|l| {
            let mut p = l.splitn(4, SEP);
            Some(Commit { hash: p.next()?.into(), short: p.next()?.into(), date: p.next()?.into(), message: p.next()?.into() })
        })
        .collect()
}

pub fn log(root: &Path, rel_path: &str) -> Result<Vec<Commit>, String> {
    let fmt = format!("--format=%H{SEP}%h{SEP}%aI{SEP}%s");
    // a repository with no commits yet has an empty history rather than an error
    if git(root, &["rev-parse", "--verify", "HEAD"]).is_err() {
        return Ok(vec![]);
    }
    let out = git(root, &["log", "--follow", "-n", "100", &fmt, "--", rel_path])?;
    Ok(parse_log(&out))
}

/// Recent repository-wide commits across the vault (used for Cross-Agent Activity Timeline).
pub fn log_all(root: &Path, limit: usize) -> Result<Vec<Commit>, String> {
    if !root.join(".git").exists() || git(root, &["rev-parse", "--verify", "HEAD"]).is_err() {
        return Ok(vec![]);
    }
    let fmt = format!("--format=%H{SEP}%h{SEP}%aI{SEP}%s");
    let cap = limit.clamp(1, 200).to_string();
    let out = git(root, &["log", "-n", &cap, &fmt])?;
    Ok(parse_log(&out))
}

/// Revisions are passed to git, so only hex object names are accepted (no option or ref injection).
pub fn valid_rev(rev: &str) -> bool {
    (4..=40).contains(&rev.len()) && rev.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn show(root: &Path, rev: &str, rel_path: &str) -> Result<String, String> {
    if !valid_rev(rev) {
        return Err("invalid revision".into());
    }
    git(root, &["show", &format!("{rev}:{rel_path}")])
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn parses_log_lines() {
        let s = format!("aaa{SEP}aa{SEP}2026-01-01T00:00:00+00:00{SEP}First: with colon\nbbb{SEP}bb{SEP}2026-01-02T00:00:00+00:00{SEP}Second");
        let c = parse_log(&s);
        assert_eq!(c.len(), 2);
        assert_eq!(c[0], Commit { hash: "aaa".into(), short: "aa".into(), date: "2026-01-01T00:00:00+00:00".into(), message: "First: with colon".into() });
        assert!(parse_log("").is_empty());
    }

    #[test]
    fn only_hex_revisions_are_accepted() {
        assert!(valid_rev("abcd1234"));
        assert!(!valid_rev("abc"));
        assert!(!valid_rev("HEAD"));
        assert!(!valid_rev("--output=x"));
        assert!(!valid_rev("abcd123g"));
    }

    #[test]
    fn full_history_flow_with_real_git() {
        let d = std::env::temp_dir().join(format!("paperrock-git-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        if !status(&d).available {
            eprintln!("git not installed, skipping");
            return;
        }
        assert!(!status(&d).is_repo);
        init(&d).unwrap();
        assert!(status(&d).is_repo);
        assert!(log(&d, "a.md").unwrap().is_empty(), "no commits yet");
        assert!(!snapshot(&d, "nothing").unwrap(), "empty repo has nothing to commit");

        fs::write(d.join("a.md"), "one").unwrap();
        assert!(snapshot(&d, "First version").unwrap());
        fs::write(d.join("a.md"), "two").unwrap();
        fs::write(d.join("b.md"), "other").unwrap();
        assert!(snapshot(&d, "").unwrap());
        assert!(!snapshot(&d, "again").unwrap(), "unchanged tree: no new commit");

        let history = log(&d, "a.md").unwrap();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].message, "Snapshot");
        assert_eq!(history[1].message, "First version");
        assert_eq!(log(&d, "b.md").unwrap().len(), 1, "history is per file");
        assert_eq!(log_all(&d, 10).unwrap().len(), 2);
        assert_eq!(show(&d, &history[1].hash, "a.md").unwrap(), "one");
        assert_eq!(show(&d, &history[0].short, "a.md").unwrap(), "two");
        assert!(show(&d, "--help", "a.md").is_err());
        let _ = fs::remove_dir_all(&d);
    }
}
