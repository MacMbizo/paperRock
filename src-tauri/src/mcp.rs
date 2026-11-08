//! Minimal MCP (Model Context Protocol) server over stdio, exposing a workspace of markdown notes to agents.
//! Newline-delimited JSON-RPC 2.0. Read-only unless started with `--allow-write`.

use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

use crate::library;

pub struct Ctx {
    pub root: PathBuf,
    pub allow_write: bool,
}

const SUPPORTED: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

fn tool_defs(allow_write: bool) -> Value {
    let mut tools = vec![
        json!({"name": "list_notes", "description": "List markdown notes in the workspace (paths relative to the workspace root). Optionally limit to a folder.",
            "inputSchema": {"type": "object", "properties": {"folder": {"type": "string", "description": "Folder path relative to the root"}}}}),
        json!({"name": "read_note", "description": "Read one note (full markdown including YAML frontmatter).",
            "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}),
        json!({"name": "search_notes", "description": "Case-insensitive text search over note contents and file names. Returns up to 50 hits with a snippet.",
            "inputSchema": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}),
        json!({"name": "get_links", "description": "List the [[wiki link]] targets that a note contains.",
            "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}),
    ];
    tools.push(json!({"name": "list_library", "description": "List the shared library of agents and skills (name and when to use). Check this when a task might match a reusable skill or agent, then call get_skill or get_agent.",
        "inputSchema": {"type": "object", "properties": {"kind": {"type": "string", "enum": ["agents", "skills"]}}}}));
    tools.push(json!({"name": "get_skill", "description": "Get the full instructions of a skill from the library by name. Follow them for the current task.",
        "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "task": {"type": "string", "description": "Optional task to append"}}, "required": ["name"]}}));
    tools.push(json!({"name": "get_agent", "description": "Get an agent definition (role prompt, preferred tools and model) from the library by name.",
        "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "task": {"type": "string", "description": "Optional task to append"}}, "required": ["name"]}}));
    if allow_write {
        tools.push(json!({"name": "write_note", "description": "Create or overwrite a note with the given full markdown content. Parent folders are created.",
            "inputSchema": {"type": "object", "properties": {"path": {"type": "string", "description": "Must end in .md"}, "content": {"type": "string"}}, "required": ["path", "content"]}}));
    }
    Value::Array(tools)
}

/// Unique prompt/resource name per library entry, e.g. `skill-pdf` / `agent-reviewer`.
fn prompt_name(i: &library::Item) -> String {
    format!("{}-{}", i.kind.trim_end_matches('s'), i.name)
}

fn resource_uri(i: &library::Item) -> String {
    format!("paperrock://{}/{}", i.kind, i.name)
}

fn note_path(ctx: &Ctx, rel: &str) -> Result<PathBuf, String> {
    if !rel.to_lowercase().ends_with(".md") {
        return Err("only .md notes are accessible".into());
    }
    crate::resolve(&ctx.root, rel)
}

fn text(s: String) -> Value {
    json!({"content": [{"type": "text", "text": s}]})
}

fn tool_error(s: impl Into<String>) -> Value {
    json!({"content": [{"type": "text", "text": s.into()}], "isError": true})
}

fn arg<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args.get(key).and_then(|v| v.as_str()).ok_or_else(|| format!("missing string argument `{key}`"))
}

pub fn call_tool(ctx: &Ctx, name: &str, args: &Value) -> Value {
    let run = || -> Result<String, String> {
        match name {
            "list_notes" => {
                let base = match args.get("folder").and_then(|v| v.as_str()).filter(|f| !f.is_empty()) {
                    Some(f) => crate::resolve(&ctx.root, f)?,
                    None => ctx.root.clone(),
                };
                let mut files = vec![];
                crate::collect_md(&base, &mut files);
                let mut rel: Vec<String> = files.iter().map(|f| crate::rel_string(&ctx.root, f)).collect();
                rel.sort_by_key(|p| p.to_lowercase());
                Ok(if rel.is_empty() { "(no notes)".into() } else { rel.join("\n") })
            }
            "read_note" => fs::read_to_string(note_path(ctx, arg(args, "path")?)?).map_err(|e| e.to_string()),
            "search_notes" => {
                let hits = crate::search_in(&ctx.root, arg(args, "query")?);
                Ok(if hits.is_empty() {
                    "(no matches)".into()
                } else {
                    hits.iter().map(|h| if h.snippet.is_empty() { h.path.clone() } else { format!("{}: {}", h.path, h.snippet) }).collect::<Vec<_>>().join("\n")
                })
            }
            "get_links" => {
                let t = fs::read_to_string(note_path(ctx, arg(args, "path")?)?).map_err(|e| e.to_string())?;
                let l = crate::extract_links(&t);
                Ok(if l.is_empty() { "(no links)".into() } else { l.join("\n") })
            }
            "list_library" => {
                let kind = args.get("kind").and_then(|v| v.as_str());
                let items = library::scan(&ctx.root);
                let lines: Vec<String> = items
                    .iter()
                    .filter(|i| kind.is_none_or(|k| k == i.kind))
                    .map(|i| format!("{} {} - {}", if i.kind == "skills" { "skill" } else { "agent" }, i.name, i.description))
                    .collect();
                Ok(if lines.is_empty() { "(the library is empty)".into() } else { lines.join("\n") })
            }
            "get_skill" | "get_agent" => {
                let kind = if name == "get_skill" { "skills" } else { "agents" };
                let wanted = arg(args, "name")?;
                let items = library::scan(&ctx.root);
                match library::find(&items, kind, wanted) {
                    Some(i) => Ok(library::instructions(i, args.get("task").and_then(|v| v.as_str()))),
                    None => {
                        let avail: Vec<&str> = items.iter().filter(|i| i.kind == kind).map(|i| i.name.as_str()).collect();
                        Err(format!("no {} named \"{wanted}\" (available: {})", kind.trim_end_matches('s'), if avail.is_empty() { "none".into() } else { avail.join(", ") }))
                    }
                }
            }
            "write_note" if ctx.allow_write => {
                let path = note_path(ctx, arg(args, "path")?)?;
                let content = arg(args, "content")?;
                if let Some(dir) = path.parent() {
                    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
                }
                let tmp = path.with_extension("md.tmp");
                fs::write(&tmp, content).map_err(|e| e.to_string())?;
                fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
                Ok(format!("wrote {}", arg(args, "path")?))
            }
            "write_note" => Err("writing is disabled; restart the server with --allow-write".into()),
            _ => Err(format!("unknown tool `{name}`")),
        }
    };
    match run() {
        Ok(s) => text(s),
        Err(e) => tool_error(e),
    }
}

/// Handle one JSON-RPC message. Returns `None` for notifications (no response is sent).
pub fn handle(ctx: &Ctx, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let reply = |result: Value| id.clone().map(|id| json!({"jsonrpc": "2.0", "id": id, "result": result}));
    let error = |code: i64, message: &str| id.clone().map(|id| json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}}));

    if id.is_none() {
        return None; // notification (e.g. notifications/initialized)
    }
    match method {
        "initialize" => {
            let asked = msg.pointer("/params/protocolVersion").and_then(|v| v.as_str()).unwrap_or("");
            let version = if SUPPORTED.contains(&asked) { asked } else { SUPPORTED[0] };
            reply(json!({
                "protocolVersion": version,
                "capabilities": {"tools": {}, "prompts": {}, "resources": {}},
                "serverInfo": {"name": "paperrock", "version": env!("CARGO_PKG_VERSION")},
                "instructions": "paperRock holds a shared library of reusable agents and skills plus the user's markdown notes. \
                    When a task may match a reusable skill or agent, call list_library, then get_skill or get_agent and follow what it returns. \
                    Use search_notes and read_note for the user's own notes."
            }))
        }
        "ping" => reply(json!({})),
        "tools/list" => reply(json!({"tools": tool_defs(ctx.allow_write)})),
        "prompts/list" => {
            let prompts: Vec<Value> = library::scan(&ctx.root)
                .iter()
                .map(|i| {
                    json!({"name": prompt_name(i), "title": i.name, "description": i.description,
                        "arguments": [{"name": "task", "description": "What you want done (optional)", "required": false}]})
                })
                .collect();
            reply(json!({"prompts": prompts}))
        }
        "prompts/get" => {
            let wanted = msg.pointer("/params/name").and_then(|v| v.as_str()).unwrap_or("");
            let items = library::scan(&ctx.root);
            match items.iter().find(|i| prompt_name(i) == wanted) {
                Some(i) => {
                    let task = msg.pointer("/params/arguments/task").and_then(|v| v.as_str());
                    reply(json!({"description": i.description,
                        "messages": [{"role": "user", "content": {"type": "text", "text": library::instructions(i, task)}}]}))
                }
                None => error(-32602, "unknown prompt"),
            }
        }
        "resources/list" => {
            let resources: Vec<Value> = library::scan(&ctx.root)
                .iter()
                .map(|i| json!({"uri": resource_uri(i), "name": prompt_name(i), "title": i.name, "description": i.description, "mimeType": "text/markdown"}))
                .collect();
            reply(json!({"resources": resources}))
        }
        "resources/read" => {
            let uri = msg.pointer("/params/uri").and_then(|v| v.as_str()).unwrap_or("");
            match library::scan(&ctx.root).iter().find(|i| resource_uri(i) == uri) {
                Some(i) => reply(json!({"contents": [{"uri": uri, "mimeType": "text/markdown", "text": library::instructions(i, None)}]})),
                None => error(-32002, "resource not found"),
            }
        }
        "tools/call" => {
            let name = msg.pointer("/params/name").and_then(|v| v.as_str());
            match name {
                Some(n) => reply(call_tool(ctx, n, msg.pointer("/params/arguments").unwrap_or(&json!({})))),
                None => error(-32602, "missing tool name"),
            }
        }
        _ => error(-32601, "method not found"),
    }
}

/// Serve until stdin closes. Protocol messages go to stdout only; diagnostics to stderr.
pub fn serve(ctx: &Ctx, input: impl BufRead, mut out: impl Write) -> std::io::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => handle(ctx, &msg),
            Err(_) => Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": "parse error"}})),
        };
        if let Some(r) = response {
            writeln!(out, "{r}")?;
            out.flush()?;
        }
    }
    Ok(())
}

pub fn run_cli(args: &[String]) -> i32 {
    let allow_write = args.iter().any(|a| a == "--allow-write");
    let Some(dir) = args.iter().find(|a| !a.starts_with("--")) else {
        eprintln!("usage: paperrock-mcp <workspace-folder> [--allow-write]");
        return 2;
    };
    let root = Path::new(dir);
    if !root.is_dir() {
        eprintln!("not a directory: {dir}");
        return 2;
    }
    let ctx = Ctx { root: root.to_path_buf(), allow_write };
    eprintln!("paperrock-mcp serving {dir} ({})", if allow_write { "read/write" } else { "read-only" });
    match serve(&ctx, std::io::stdin().lock(), std::io::stdout().lock()) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("io error: {e}");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup(name: &str, allow_write: bool) -> Ctx {
        let d = std::env::temp_dir().join(format!("paperrock-mcp-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(d.join("sub")).unwrap();
        fs::write(d.join("a.md"), "Alpha text with [[Beta]] and [[sub/c|see]]").unwrap();
        fs::write(d.join("sub").join("c.md"), "Gamma needle here").unwrap();
        fs::write(d.join("secret.txt"), "not a note").unwrap();
        Ctx { root: d, allow_write }
    }

    fn rpc(ctx: &Ctx, v: Value) -> Value {
        handle(ctx, &v).expect("response")
    }

    fn tool_text(r: &Value) -> String {
        r["result"]["content"][0]["text"].as_str().unwrap().to_string()
    }

    #[test]
    fn initialize_negotiates_version_and_declares_tools() {
        let c = setup("init", false);
        let r = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}));
        assert_eq!(r["result"]["protocolVersion"], "2024-11-05");
        assert!(r["result"]["capabilities"]["tools"].is_object());
        let r = rpc(&c, json!({"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}));
        assert_eq!(r["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(r["id"], 2);
    }

    #[test]
    fn notifications_get_no_response_and_unknown_methods_error() {
        let c = setup("notif", false);
        assert!(handle(&c, &json!({"jsonrpc":"2.0","method":"notifications/initialized"})).is_none());
        let r = rpc(&c, json!({"jsonrpc":"2.0","id":3,"method":"nope"}));
        assert_eq!(r["error"]["code"], -32601);
        assert_eq!(rpc(&c, json!({"jsonrpc":"2.0","id":4,"method":"ping"}))["result"], json!({}));
    }

    #[test]
    fn write_tool_is_only_listed_when_enabled() {
        let names = |allow| {
            let c = setup("list", allow);
            let r = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}));
            r["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect::<Vec<_>>()
        };
        assert!(!names(false).contains(&"write_note".to_string()));
        assert!(names(true).contains(&"write_note".to_string()));
    }

    #[test]
    fn reads_lists_searches_and_links() {
        let c = setup("read", false);
        let call = |name: &str, args: Value| rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args}}));
        assert_eq!(tool_text(&call("list_notes", json!({}))), "a.md\nsub/c.md");
        assert_eq!(tool_text(&call("list_notes", json!({"folder":"sub"}))), "sub/c.md");
        assert!(tool_text(&call("read_note", json!({"path":"sub/c.md"}))).contains("Gamma"));
        assert!(tool_text(&call("search_notes", json!({"query":"NEEDLE"}))).starts_with("sub/c.md:"));
        assert_eq!(tool_text(&call("get_links", json!({"path":"a.md"}))), "Beta\nsub/c");
        assert_eq!(tool_text(&call("search_notes", json!({"query":"zzzz"}))), "(no matches)");
    }

    #[test]
    fn rejects_escapes_non_markdown_and_bad_arguments() {
        let c = setup("deny", true);
        for path in ["../outside.md", "/abs.md", "secret.txt", "C:/Windows/x.md"] {
            let r = call_tool(&c, "read_note", &json!({"path": path}));
            assert_eq!(r["isError"], true, "{path}");
            let w = call_tool(&c, "write_note", &json!({"path": path, "content": "x"}));
            assert_eq!(w["isError"], true, "{path}");
        }
        assert_eq!(call_tool(&c, "read_note", &json!({}))["isError"], true);
        assert_eq!(call_tool(&c, "nope", &json!({}))["isError"], true);
        assert_eq!(call_tool(&c, "read_note", &json!({"path":"missing.md"}))["isError"], true);
    }

    #[test]
    fn writing_requires_the_flag_and_creates_folders_atomically() {
        let ro = setup("ro", false);
        let r = call_tool(&ro, "write_note", &json!({"path":"x.md","content":"hi"}));
        assert_eq!(r["isError"], true);
        assert!(!ro.root.join("x.md").exists());

        let rw = setup("rw", true);
        let r = call_tool(&rw, "write_note", &json!({"path":"new/dir/n.md","content":"hello"}));
        assert!(r.get("isError").is_none());
        assert_eq!(fs::read_to_string(rw.root.join("new/dir/n.md")).unwrap(), "hello");
        assert!(!rw.root.join("new/dir/n.md.tmp").exists());
    }

    #[test]
    fn serve_speaks_line_delimited_json_and_survives_garbage() {
        let c = setup("serve", false);
        let input = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n\nnot json\n{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}\n{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"ping\"}\n";
        let mut out = Vec::new();
        serve(&c, input.as_bytes(), &mut out).unwrap();
        let lines: Vec<Value> = String::from_utf8(out).unwrap().lines().map(|l| serde_json::from_str(l).unwrap()).collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0]["id"], 1);
        assert_eq!(lines[1]["error"]["code"], -32700);
        assert_eq!(lines[2]["id"], 2);
    }

    fn with_library(name: &str) -> Ctx {
        let c = setup(name, false);
        fs::create_dir_all(c.root.join("lib/skills")).unwrap();
        fs::create_dir_all(c.root.join("lib/agents")).unwrap();
        fs::write(c.root.join("lib/skills/_schema.yaml"), "exportKind: skills\nfields: []\n").unwrap();
        fs::write(c.root.join("lib/agents/_schema.yaml"), "exportKind: agents\nfields: []\n").unwrap();
        fs::write(c.root.join("lib/skills/pdf.md"), "---\nname: pdf\ndescription: Work with PDF files\n---\n# Steps\n1. Open it\n").unwrap();
        fs::write(c.root.join("lib/agents/rev.md"), "---\nname: reviewer\ndescription: Reviews code\ntools: [Read]\n---\nYou review.\n").unwrap();
        c
    }

    #[test]
    fn library_tools_list_and_fetch_skills_and_agents() {
        let c = with_library("libtools");
        assert_eq!(tool_text_of(&c, "list_library", json!({})), "agent reviewer - Reviews code\nskill pdf - Work with PDF files");
        assert_eq!(tool_text_of(&c, "list_library", json!({"kind":"skills"})), "skill pdf - Work with PDF files");
        let s = tool_text_of(&c, "get_skill", json!({"name":"pdf","task":"merge a.pdf and b.pdf"}));
        assert!(s.contains("# Steps") && s.ends_with("Task: merge a.pdf and b.pdf"));
        assert!(tool_text_of(&c, "get_agent", json!({"name":"reviewer"})).contains("Preferred tools: Read"));
        let missing = call_tool(&c, "get_skill", &json!({"name":"nope"}));
        assert_eq!(missing["isError"], true);
        assert!(missing["content"][0]["text"].as_str().unwrap().contains("available: pdf"));
        // a skill name does not resolve as an agent
        assert_eq!(call_tool(&c, "get_agent", &json!({"name":"pdf"}))["isError"], true);
    }

    fn tool_text_of(c: &Ctx, name: &str, args: Value) -> String {
        call_tool(c, name, &args)["content"][0]["text"].as_str().unwrap().to_string()
    }

    #[test]
    fn prompts_and_resources_expose_the_library() {
        let c = with_library("promptres");
        let r = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"prompts/list"}));
        let names: Vec<&str> = r["result"]["prompts"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["agent-reviewer", "skill-pdf"]);

        let g = rpc(&c, json!({"jsonrpc":"2.0","id":2,"method":"prompts/get","params":{"name":"skill-pdf","arguments":{"task":"split it"}}}));
        let text = g["result"]["messages"][0]["content"]["text"].as_str().unwrap();
        assert!(text.contains("Follow the skill \"pdf\"") && text.ends_with("Task: split it"));
        assert_eq!(rpc(&c, json!({"jsonrpc":"2.0","id":3,"method":"prompts/get","params":{"name":"skill-nope"}}))["error"]["code"], -32602);

        let l = rpc(&c, json!({"jsonrpc":"2.0","id":4,"method":"resources/list"}));
        assert_eq!(l["result"]["resources"][1]["uri"], "paperrock://skills/pdf");
        let rd = rpc(&c, json!({"jsonrpc":"2.0","id":5,"method":"resources/read","params":{"uri":"paperrock://agents/reviewer"}}));
        assert!(rd["result"]["contents"][0]["text"].as_str().unwrap().contains("You review."));
        assert_eq!(rpc(&c, json!({"jsonrpc":"2.0","id":6,"method":"resources/read","params":{"uri":"paperrock://skills/../secret"}}))["error"]["code"], -32002);
    }

    #[test]
    fn initialize_advertises_prompts_resources_and_usage_instructions() {
        let c = setup("caps", false);
        let r = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}));
        assert!(r["result"]["capabilities"]["prompts"].is_object() && r["result"]["capabilities"]["resources"].is_object());
        assert!(r["result"]["instructions"].as_str().unwrap().contains("list_library"));
    }
}
