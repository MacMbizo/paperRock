//! Minimal MCP (Model Context Protocol) server over stdio, exposing a workspace of markdown notes to agents.
//! Newline-delimited JSON-RPC 2.0. Read-only unless started with `--allow-write`.

use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

use crate::{library, memory, nudge, semantic_memory};

pub struct Ctx {
    /// the notes workspace (empty path when the server runs with a memory vault only)
    pub root: PathBuf,
    pub allow_write: bool,
    pub has_workspace: bool,
    /// the memory vault, when one is connected
    pub vault: Option<PathBuf>,
    /// the connected client runs a local model, so `local-only` memories may be served to it
    pub local_client: bool,
    /// use the user's local Ollama embeddings to improve memory_recall (off in tests)
    pub semantic: bool,
    /// MCP clientInfo.name captured during `initialize`, used for automatic origin attribution
    pub client_name: std::sync::Mutex<String>,
}

impl Ctx {
    pub fn new(root: PathBuf, allow_write: bool) -> Ctx {
        Ctx {
            root,
            allow_write,
            has_workspace: true,
            vault: None,
            local_client: false,
            semantic: false,
            client_name: std::sync::Mutex::new(String::new()),
        }
    }
}

fn client_origin(ctx: &Ctx) -> String {
    let guard = ctx.client_name.lock().unwrap();
    let s = guard.trim();
    if s.is_empty() { "mcp".into() } else { s.to_string() }
}

const SUPPORTED: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

fn memory_tool_defs() -> Vec<Value> {
    vec![
        json!({"name": "memory_briefing", "description": "Get the user's memory briefing: preferences, corrections, lessons and project context saved by paperRock. Call this at the start of a session or project, then follow what it says about how this user likes to work.",
            "inputSchema": {"type": "object", "properties": {
                "project": {"type": "string", "description": "Project name, to include that project's notes"},
                "domain": {"type": "string", "description": "Optional domain or tech topics to prioritize (e.g. \"mobile, pwa\" or \"security\")"}
            }}}),
        json!({"name": "memory_recall", "description": "Search the user's saved memories for a topic and read the details. Use before making choices the user may have opinions about (style, tools, UI, process).",
            "inputSchema": {"type": "object", "properties": {"query": {"type": "string"}, "project": {"type": "string"}}, "required": ["query"]}}),
        json!({"name": "memory_remember", "description": "Save a durable learning about the user or a project: a preference, a correction they gave, a lesson from a mistake, project context. One fact per memory, with the reason. Never include secrets. Set explicit=true only when the user asked you to remember it. Depending on the user's mode, observed memories may wait in an inbox for their approval.",
            "inputSchema": {"type": "object", "properties": {
                "name": {"type": "string", "description": "Short title; reusing a name updates that memory"},
                "type": {"type": "string", "enum": memory::TYPES},
                "description": {"type": "string", "description": "One line: what this is and when it applies"},
                "body": {"type": "string", "description": "The fact, why it matters, and how to apply it"},
                "scope": {"type": "string", "description": "global (default), project:<name> or domain:<area>"},
                "trigger": {"type": "string", "description": "For lessons: when this applies, e.g. \"when editing TypeScript\""},
                "tags": {"type": "array", "items": {"type": "string"}},
                "linked": {"type": "array", "items": {"type": "string"}, "description": "Optional related skills or memories, e.g. [\"skill:mobile-ui\"]"},
                "surface": {"type": "string", "enum": ["always", "digest", "silent"], "description": "always = a watch-out the user wants flagged whenever it changes"},
                "share": {"type": "string", "enum": ["any", "local-only", "never"]},
                "explicit": {"type": "boolean", "description": "true only if the user asked you to remember this"},
                "force": {"type": "boolean", "description": "Save even if a similar memory exists"}},
                "required": ["name", "type", "description", "body"]}}),
        json!({"name": "memory_confirm", "description": "Mark a memory as still true (resets its staleness). Use when you relied on it and it held.",
            "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}}),
        json!({"name": "memory_forget", "description": "Remove a memory that is wrong or no longer true (moved to a recoverable trash).",
            "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}}),
    ]
}

fn hub_tool_defs() -> Vec<Value> {
    vec![
        json!({"name": "hub_plan", "description": "Unified smart router across both Engineering Hub toolkits and Vault Skills/Agents/Commands: given a goal, returns matching multi-step Workflow Recipes + top Hub resources & Vault playbooks with exact fetch calls and your personal taste notes.",
            "inputSchema": {"type": "object", "properties": {
                "task": {"type": "string", "description": "What you are building or trying to achieve"}
            }, "required": ["task"]}}),
        json!({"name": "hub_stacks", "description": "List the user's Engineering Hub toolboxes/stacks (e.g. Web UI Craft, Reference & Cloning, Motion & Video, 3D & Blender) and saved Workflow Recipes. Call on demand instead of guessing external repos.",
            "inputSchema": {"type": "object", "properties": {}}}),
        json!({"name": "hub_search", "description": "Search the user's Engineering Hub across registered skill packs, DESIGN.md reference specs, component/motion libraries, and CLI tools (plus all indexed sub-items). Filter optionally by `stack` or `kind`.",
            "inputSchema": {"type": "object", "properties": {
                "query": {"type": "string", "description": "Search keywords (e.g. \"card animation\", \"linear\", \"tailwind\")"},
                "stack": {"type": "string", "description": "Optional stack name filter (e.g. \"Web UI Craft\", \"3D & Blender\")"},
                "kind": {"type": "string", "enum": ["skill", "reference", "library", "tool"]}
            }}}),
        json!({"name": "hub_get", "description": "Load a specific Engineering Hub resource card, workflow recipe (`recipe:<slug>`), OR pass `item` to read only one specific sub-item (e.g. one DESIGN.md or one component file), always accompanied by the user's linked personal taste notes.",
            "inputSchema": {"type": "object", "properties": {
                "id": {"type": "string", "description": "Resource slug (e.g. \"react-bits\", \"awesome-design-md\") or recipe slug (e.g. \"recipe:web-design-craft\")"},
                "item": {"type": "string", "description": "Optional sub-item name or title for surgical single-file fetch"}
            }, "required": ["id"]}}),
    ]
}

fn tool_defs(ctx: &Ctx) -> Value {
    let allow_write = ctx.allow_write;
    let mut tools = vec![];
    if ctx.vault.is_some() {
        tools.extend(memory_tool_defs());
        tools.extend(hub_tool_defs());
    }
    if ctx.vault.is_some() || ctx.has_workspace {
        tools.push(json!({"name": "list_library", "description": "Search the shared library of skills, agents and slash commands (name and when to use). Check this when a task might match a reusable skill, agent or command, then call get_skill, get_agent or get_command.",
            "inputSchema": {"type": "object", "properties": {
                "kind": {"type": "string", "enum": ["skills", "agents", "commands"]},
                "query": {"type": "string", "description": "Optional search words, matched separately across name, tags, category and description and ranked (e.g. \"data analysis\", \"spreadsheet\")"},
                "category": {"type": "string", "description": "Optional category filter (e.g. Data & Research, UI & Design, Security & Compliance, AI & Agents)"}
            }}}));
        tools.push(json!({"name": "get_skill", "description": "Get the full instructions of a skill from the library by name. Follow them for the current task.",
            "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "task": {"type": "string", "description": "Optional task to append"}}, "required": ["name"]}}));
        tools.push(json!({"name": "get_agent", "description": "Get an agent definition (role prompt, preferred tools and model) from the library by name.",
            "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "task": {"type": "string", "description": "Optional task to append"}}, "required": ["name"]}}));
        tools.push(json!({"name": "get_command", "description": "Get a slash command's instructions from the library by name (without the leading slash) and carry them out. `arguments` fills the command's $ARGUMENTS.",
            "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "arguments": {"type": "string", "description": "Optional arguments, as you would type after /name"}}, "required": ["name"]}}));
    }
    if !ctx.has_workspace {
        return Value::Array(tools);
    }
    tools.extend(vec![
        json!({"name": "list_notes", "description": "List markdown notes in the workspace (paths relative to the workspace root). Optionally limit to a folder.",
            "inputSchema": {"type": "object", "properties": {"folder": {"type": "string", "description": "Folder path relative to the root"}}}}),
        json!({"name": "read_note", "description": "Read one note (full markdown including YAML frontmatter).",
            "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}),
        json!({"name": "search_notes", "description": "Case-insensitive text search over note contents and file names. Returns up to 50 hits with a snippet.",
            "inputSchema": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}),
        json!({"name": "get_links", "description": "List the [[wiki link]] targets that a note contains.",
            "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}),
    ]);
    if allow_write {
        tools.push(json!({"name": "write_note", "description": "Create or overwrite a note with the given full markdown content. Parent folders are created.",
            "inputSchema": {"type": "object", "properties": {"path": {"type": "string", "description": "Must end in .md"}, "content": {"type": "string"}}, "required": ["path", "content"]}}));
    }
    Value::Array(tools)
}

/// Unique prompt/resource name per library entry, e.g. `skill-pdf` / `agent-reviewer`.
fn prompt_name(i: &library::Item) -> String {
    format!("{}-{}", library::singular(&i.kind), i.name)
}

/// The MCP tool that loads an item of this kind.
fn getter(kind: &str) -> &'static str {
    match kind {
        "skills" => "get_skill",
        "commands" => "get_command",
        _ => "get_agent",
    }
}

const MEMORY_URI: &str = "paperrock://memory/briefing";
const MAX_ADVERTISED_LIBRARY: usize = 20;

fn library_items(ctx: &Ctx) -> Vec<library::Item> {
    library::scan_combined(ctx.vault.as_deref(), if ctx.has_workspace { Some(&ctx.root) } else { None })
}

/// Items advertised proactively via MCP `prompts/list` and `resources/list`.
/// With a memory vault connected, only primary (pinned) and memory-synthesized skills are exposed upfront;
/// imported/other vault skills stay on demand via `list_library` + `get_skill`/`get_agent`.
fn advertised_library_items(ctx: &Ctx) -> Vec<library::Item> {
    let mut items = library_items(ctx);
    items.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then(b.synthesized.cmp(&a.synthesized))
            .then(a.kind.cmp(&b.kind))
            .then(a.name.cmp(&b.name))
    });
    if ctx.vault.is_some() {
        items.retain(|i| i.pinned || i.synthesized);
    }
    items.truncate(MAX_ADVERTISED_LIBRARY);
    items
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

fn opt<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty())
}

fn skill_matches_domain(item: &library::Item, tokens: &[String]) -> bool {
    if tokens.is_empty() {
        return false;
    }
    let hay = format!(
        "{} {} {} {}",
        item.name.to_lowercase(),
        item.description.to_lowercase(),
        item.category.to_lowercase(),
        item.tags.join(" ").to_lowercase()
    );
    tokens.iter().any(|t| hay.contains(t.as_str()))
}

/// Full session-start briefing (memories + prioritized skills & agents index), usable by both MCP and the UI previewer.
pub fn preview_briefing(
    vault: &Path,
    workspace: Option<&Path>,
    local_client: bool,
    project: Option<&str>,
    domain: Option<&str>,
) -> String {
    let mut out = memory::briefing_for(vault, local_client, project, domain, 5200);
    let domain_tokens: Vec<String> = domain
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|d| {
            d.split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
                .map(|t| t.trim().to_lowercase())
                .filter(|t| t.chars().count() >= 2)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let mut items = library::scan_combined(Some(vault), workspace);
    items.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then(skill_matches_domain(b, &domain_tokens).cmp(&skill_matches_domain(a, &domain_tokens)))
            .then(b.synthesized.cmp(&a.synthesized))
            .then(a.kind.cmp(&b.kind))
            .then(a.name.cmp(&b.name))
    });
    if !items.is_empty() {
        let mut block = String::from("\n## Available skills & agents\nPinned (★), synthesized (✦), and domain-matched skills ready via `get_skill` / `get_agent`:\n");
        let mut count = 0usize;
        for item in items.iter().filter(|i| {
            i.pinned || i.synthesized || (!domain_tokens.is_empty() && skill_matches_domain(i, &domain_tokens))
        }) {
            if count >= 12 {
                break;
            }
            let kind = library::singular(&item.kind);
            let prefix = if item.pinned {
                "★ "
            } else if item.synthesized {
                "✦ "
            } else {
                ""
            };
            let line = format!("- [{kind}] {prefix}{} — {}\n", item.name, memory::clip(&item.description, 140));
            if out.len() + block.len() + line.len() > 6500 {
                break;
            }
            block.push_str(&line);
            count += 1;
        }
        let on_demand = items.len().saturating_sub(count);
        if on_demand > 0 {
            let note = format!(
                "- On-demand library: {on_demand} additional skill(s)/agent(s)/command(s) available. When asked for specialized skills (e.g. data analysis, security, accessibility), call `list_library(query=\"...\", category=\"...\")` and load with `get_skill` / `get_agent` / `get_command`.\n"
            );
            if count == 0 {
                block = format!("\n## On-demand skills library\n{note}");
                if out.len() + block.len() <= 6500 {
                    out.push_str(&block);
                }
            } else if out.len() + block.len() + note.len() <= 6500 {
                block.push_str(&note);
                out.push_str(&block);
            } else {
                out.push_str(&block);
            }
        } else if count > 0 {
            out.push_str(&block);
        }
    }
    let hub_stacks = crate::hub::stacks(vault);
    let hub_recipes = crate::hub::scan_recipes(vault);
    if !hub_stacks.is_empty() || !hub_recipes.is_empty() {
        let parts: Vec<String> = hub_stacks
            .iter()
            .take(5)
            .map(|s| format!("{} ({} resources, {} items)", s.name, s.count, s.subitem_count))
            .collect();
        let recipe_note = if hub_recipes.is_empty() {
            String::new()
        } else {
            format!("; {} workflow recipe(s)", hub_recipes.len())
        };
        let line = format!(
            "\n- Engineering Hub stacks: {}{} — call `hub_plan(task)`, `hub_search(query, stack)` or `hub_get(id, item)` on demand.\n",
            parts.join(", "),
            recipe_note
        );
        if out.len() + line.len() <= 6500 {
            out.push_str(&line);
        }
    }
    out
}

fn render_briefing(vault: &Path, ctx: &Ctx, project: Option<&str>, domain: Option<&str>) -> String {
    let ws = if ctx.has_workspace { Some(ctx.root.as_path()) } else { None };
    preview_briefing(vault, ws, ctx.local_client, project, domain)
}

fn format_recommendations(recs: &[library::SkillRecommendation]) -> String {
    if recs.is_empty() {
        return String::new();
    }
    let mut s = String::from("\n\n---\n\n## Recommended skills & agents\n");
    for rec in recs {
        let fn_name = getter(&rec.item.kind);
        s.push_str(&format!(
            "- **{}** ({}): {} — call `{fn_name}(\"{}\")`\n",
            rec.item.name, rec.reason, rec.item.description, rec.item.name
        ));
    }
    s
}

fn memory_call(vault: &Path, ctx: &Ctx, name: &str, args: &Value) -> Result<String, String> {
    let ws = if ctx.has_workspace { Some(ctx.root.as_path()) } else { None };
    match name {
        "memory_briefing" => Ok(render_briefing(vault, ctx, opt(args, "project"), opt(args, "domain"))),
        "memory_recall" => {
            let (query, project) = (arg(args, "query")?, opt(args, "project"));
            // meaning-based ranking when the user's local Ollama is available; keyword recall otherwise
            let sem = if ctx.semantic {
                semantic_memory::app_config_dir().and_then(|d| semantic_memory::local_embed_settings(&d)).and_then(|s| {
                    let cands = memory::recall_candidates(vault, ctx.local_client, project);
                    semantic_memory::vectors(vault, &s, &cands, query)
                })
            } else {
                None
            };
            let (mut out, matched) = memory::recall_with_items(vault, ctx.local_client, query, project, 6, sem.as_ref());
            let recs = library::recommend_skills(vault, ws, &matched, query, 3);
            if !recs.is_empty() {
                out.push_str(&format_recommendations(&recs));
            }
            Ok(out)
        }
        "memory_remember" => {
            let tags: Vec<String> = args
                .get("tags")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let linked: Vec<String> = args
                .get("linked")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let mem_name = arg(args, "name")?.to_string();
            let mem_desc = arg(args, "description")?.to_string();
            let query_hint = format!("{mem_name} {mem_desc} {}", tags.join(" "));
            let req = memory::Req {
                name: mem_name,
                description: mem_desc,
                body: arg(args, "body")?.to_string(),
                mtype: arg(args, "type")?.to_string(),
                scope: opt(args, "scope").map(String::from),
                tags,
                surface: opt(args, "surface").map(String::from),
                share: opt(args, "share").map(String::from),
                confidence: None,
                explicit: args.get("explicit").and_then(|v| v.as_bool()).unwrap_or(false),
                origin: client_origin(ctx),
                force: args.get("force").and_then(|v| v.as_bool()).unwrap_or(false),
                trigger: opt(args, "trigger").map(String::from),
                linked,
            };
            let (mut msg, saved_slug) = match memory::remember(vault, req)? {
                memory::Outcome::Saved { slug, updated } => (
                    format!("{} memory \"{slug}\"", if updated { "updated" } else { "saved" }),
                    slug,
                ),
                memory::Outcome::Queued { slug } => (
                    format!("proposed memory \"{slug}\"; it is waiting in the user's inbox for approval and is not active yet"),
                    slug,
                ),
                memory::Outcome::Similar { slug } => return Err(format!("a similar memory already exists: \"{slug}\". Reuse its name to update it, or pass force=true to save a separate one")),
            };
            let recs = library::recommend_skills(vault, ws, &[], &query_hint, 2);
            if let Some(first) = recs.first() {
                let fn_name = getter(&first.item.kind);
                msg.push_str(&format!("\nRelated skill: `{}` (call `{fn_name}`)", first.item.name));
            }
            if let Some(cand) = memory::scan(vault)
                .into_iter()
                .chain(memory::scan_inbox(vault))
                .find(|m| m.slug == saved_slug)
            {
                let conflicts = memory::detect_conflicts_for(vault, &cand);
                for (other, reason) in conflicts.into_iter().take(2) {
                    msg.push_str(&format!(
                        "\nWarning: possible contradiction with \"{}\" ({reason}) — review or supersede in paperRock Health tab.",
                        other.slug
                    ));
                }
            }
            Ok(msg)
        }
        "memory_confirm" => memory::confirm(vault, arg(args, "name")?).map(|s| format!("confirmed \"{s}\"")),
        "memory_forget" => memory::forget(vault, arg(args, "name")?).map(|s| format!("forgot \"{s}\" (recoverable from the vault's _trash folder)")),
        _ => Err(format!("unknown tool `{name}`")),
    }
}

fn personal_taste_overlay_for(vault: &Path, ctx: &Ctx, slugs: &[String], label: &str) -> String {
    if slugs.is_empty() {
        return String::new();
    }
    let link_keys: Vec<String> = slugs
        .iter()
        .map(|s| match crate::hub::parse_step_target(s) {
            crate::hub::StepTarget::Hub { slug } => format!("hub:{slug}").to_lowercase(),
            crate::hub::StepTarget::Library { kind, name } => format!("{}:{name}", library::singular(kind)).to_lowercase(),
        })
        .collect();
    let slug_lowers: Vec<String> = slugs
        .iter()
        .map(|s| match crate::hub::parse_step_target(s) {
            crate::hub::StepTarget::Hub { slug } => slug.to_lowercase(),
            crate::hub::StepTarget::Library { name, .. } => name.to_lowercase(),
        })
        .collect();
    let t = memory::today();
    let notes: Vec<memory::Memory> = memory::scan(vault)
        .into_iter()
        .filter(|m| memory::live(m, &t) && memory::visible_to(m, ctx.local_client))
        .filter(|m| {
            m.linked.iter().any(|lk| link_keys.iter().any(|k| lk.eq_ignore_ascii_case(k)))
                || m.tags.iter().any(|tg| slug_lowers.iter().any(|s| tg.trim().eq_ignore_ascii_case(s)))
        })
        .collect();
    if notes.is_empty() {
        return String::new();
    }
    let mut s = format!("## Your personal notes & rules for {label}\n");
    for m in notes.iter().take(6) {
        s.push_str(&format!("- [{}] **{}**: {}", m.mtype, m.name, m.description));
        if !m.body.trim().is_empty() {
            s.push_str(&format!(" — {}", memory::clip(&m.body.replace('\n', " "), 240)));
        }
        s.push('\n');
    }
    s.push('\n');
    s
}

fn personal_taste_overlay(vault: &Path, ctx: &Ctx, res: &crate::hub::HubResource) -> String {
    personal_taste_overlay_for(vault, ctx, std::slice::from_ref(&res.slug), &res.name)
}

fn step_fetch_call(step: &crate::hub::RecipeStep) -> String {
    match crate::hub::parse_step_target(&step.resource) {
        crate::hub::StepTarget::Hub { slug } => {
            if step.item.is_empty() {
                format!("`hub_get(\"{slug}\")`")
            } else {
                format!("`hub_get(\"{slug}\", \"{}\")`", step.item)
            }
        }
        crate::hub::StepTarget::Library { kind, name } => format!("`{}(\"{name}\")`", getter(kind)),
    }
}

fn format_recipe_card(r: &crate::hub::HubRecipe) -> String {
    let mut out = format!("# Workflow Recipe: {} (`{}` · {})\n{}\n", r.name, r.slug, r.stack, r.description);
    if !r.triggers.is_empty() {
        out.push_str(&format!("Triggers: {}\n", r.triggers.join(", ")));
    }
    out.push_str("\n## Pipeline steps\n");
    for (idx, step) in r.steps.iter().enumerate() {
        let role_tag = if step.role.is_empty() { String::new() } else { format!("[{}] ", step.role) };
        let fetch = step_fetch_call(step);
        out.push_str(&format!(
            "{}. {}`{}` — {} -> {fetch}\n",
            idx + 1,
            role_tag,
            step.resource,
            step.instruction
        ));
    }
    out
}

fn hub_call(vault: &Path, ctx: &Ctx, name: &str, args: &Value) -> Result<String, String> {
    let ws = if ctx.has_workspace { Some(ctx.root.as_path()) } else { None };
    match name {
        "hub_plan" => {
            let task = arg(args, "task")?;
            let plan = crate::hub::plan_for_task(vault, task);
            let mut in_recipe_lib = std::collections::HashSet::new();
            for (r, _) in &plan.recipes {
                for step in &r.steps {
                    if let crate::hub::StepTarget::Library { kind, name } = crate::hub::parse_step_target(&step.resource) {
                        in_recipe_lib.insert(format!("{}:{name}", library::singular(kind)).to_lowercase());
                    }
                }
            }
            let lib_recs: Vec<library::SkillRecommendation> = library::recommend_skills(vault, ws, &[], task, 4)
                .into_iter()
                .filter(|rec| {
                    let key = format!("{}:{}", library::singular(&rec.item.kind), rec.item.name).to_lowercase();
                    !in_recipe_lib.contains(&key)
                })
                .collect();

            if plan.recipes.is_empty() && plan.resources.is_empty() && lib_recs.is_empty() {
                let st = crate::hub::stacks(vault);
                let rec = crate::hub::scan_recipes(vault);
                let mut msg = format!("No exact Hub recipe, resource, or Vault skill matched \"{task}\".\n");
                if !rec.is_empty() {
                    msg.push_str(&format!(
                        "Available recipes: {}\n",
                        rec.iter().map(|r| format!("`{}` ({})", r.slug, r.stack)).collect::<Vec<_>>().join(", ")
                    ));
                }
                if !st.is_empty() {
                    msg.push_str(&format!(
                        "Available stacks: {}\n",
                        st.iter().map(|s| s.name.as_str()).collect::<Vec<_>>().join(", ")
                    ));
                }
                return Ok(msg);
            }

            let mut target_slugs: Vec<String> = vec![];
            for (r, _) in &plan.recipes {
                for step in &r.steps {
                    if !target_slugs.contains(&step.resource) {
                        target_slugs.push(step.resource.clone());
                    }
                }
            }
            for h in &plan.resources {
                if !target_slugs.contains(&h.resource_slug) {
                    target_slugs.push(h.resource_slug.clone());
                }
            }
            for rec in &lib_recs {
                let key = format!("{}:{}", library::singular(&rec.item.kind), rec.item.name);
                if !target_slugs.contains(&key) {
                    target_slugs.push(key);
                }
            }

            let mut out = personal_taste_overlay_for(vault, ctx, &target_slugs, "this workflow");
            if !plan.recipes.is_empty() {
                out.push_str("## Recommended Workflow Recipe(s)\n");
                for (r, _score) in &plan.recipes {
                    out.push_str(&format!("\n### {} (`{}` · {})\n{}\n", r.name, r.slug, r.stack, r.description));
                    for (idx, step) in r.steps.iter().enumerate() {
                        let role_tag = if step.role.is_empty() { String::new() } else { format!("[{}] ", step.role) };
                        let fetch = step_fetch_call(step);
                        out.push_str(&format!(
                            "{}. {}`{}` — {} -> {fetch}\n",
                            idx + 1,
                            role_tag,
                            step.resource,
                            step.instruction
                        ));
                    }
                }
            }
            if !plan.resources.is_empty() {
                out.push_str("\n## Relevant Hub Resources & Sub-items\n");
                for h in plan.resources {
                    match h.matched_subitem {
                        Some(sub) => out.push_str(&format!(
                            "- [{}] `{}` / `{}` ({}) — {} -> `hub_get(\"{}\", \"{}\")`\n",
                            h.kind, h.resource_slug, sub.name, h.stack, memory::clip(&h.description, 120), h.resource_slug, sub.name
                        )),
                        None => out.push_str(&format!(
                            "- [{}] `{}` ({}) — {} -> `hub_get(\"{}\")`\n",
                            h.kind, h.resource_slug, h.stack, memory::clip(&h.description, 120), h.resource_slug
                        )),
                    }
                }
            }
            if !lib_recs.is_empty() {
                out.push_str("\n## Matching Vault Skills, Agents & Commands\n");
                for rec in lib_recs {
                    let fn_name = getter(&rec.item.kind);
                    out.push_str(&format!(
                        "- [{}] `{}` — {} -> `{fn_name}(\"{}\")`\n",
                        library::singular(&rec.item.kind),
                        rec.item.name,
                        memory::clip(&rec.item.description, 120),
                        rec.item.name
                    ));
                }
            }
            Ok(out)
        }
        "hub_stacks" => {
            let st = crate::hub::stacks(vault);
            let recipes = crate::hub::scan_recipes(vault);
            if st.is_empty() && recipes.is_empty() {
                return Ok("(the Engineering Hub is empty — add repos or tools in the paperRock Hub tab)".into());
            }
            let mut lines = vec![String::from("## Engineering Hub Stacks\nCall `hub_plan(task)`, `hub_search(query, stack)` or `hub_get(id, item)` on demand:")];
            for s in st {
                lines.push(format!(
                    "- **{}**: {} resource(s), {} indexed sub-item(s) [{}]",
                    s.name,
                    s.count,
                    s.subitem_count,
                    s.kinds.join(", ")
                ));
            }
            if !recipes.is_empty() {
                lines.push(String::from("\n## Workflow Recipes\nCall `hub_plan(task)` or `hub_get(\"recipe:<slug>\")` for ordered multi-tool pipelines:"));
                for r in recipes {
                    let chain: Vec<String> = r.steps.iter().map(|s| s.resource.clone()).collect();
                    lines.push(format!(
                        "- **{}** (`recipe:{}` · {}): {} [steps: {}]",
                        r.name,
                        r.slug,
                        r.stack,
                        r.description,
                        chain.join(" -> ")
                    ));
                }
            }
            Ok(lines.join("\n"))
        }
        "hub_search" => {
            let query = opt(args, "query").unwrap_or("");
            let stack = opt(args, "stack");
            let kind = opt(args, "kind");
            let hits = crate::hub::search(vault, query, stack, kind, 20);
            if hits.is_empty() {
                return Ok("(no matching hub resources or sub-items)".into());
            }
            let lines: Vec<String> = hits
                .into_iter()
                .map(|h| match h.matched_subitem {
                    Some(sub) => format!(
                        "- [{}] `{}` / `{}` ({}) — {} -> `hub_get(\"{}\", \"{}\")`",
                        h.kind, h.resource_slug, sub.name, h.stack, memory::clip(&h.description, 120), h.resource_slug, sub.name
                    ),
                    None => format!(
                        "- [{}] `{}` ({}) — {} -> `hub_get(\"{}\")`",
                        h.kind, h.resource_slug, h.stack, memory::clip(&h.description, 120), h.resource_slug
                    ),
                })
                .collect();
            Ok(lines.join("\n"))
        }
        "hub_get" => {
            let id = arg(args, "id")?;
            let items = crate::hub::scan(vault);
            if let Some(recipe_id) = id.strip_prefix("recipe:") {
                let recipe = crate::hub::scan_recipes(vault)
                    .into_iter()
                    .find(|r| r.slug.eq_ignore_ascii_case(recipe_id))
                    .ok_or_else(|| format!("no workflow recipe matching \"{recipe_id}\""))?;
                let slugs: Vec<String> = recipe.steps.iter().map(|s| s.resource.clone()).collect();
                let overlay = personal_taste_overlay_for(vault, ctx, &slugs, &recipe.name);
                return Ok(format!("{overlay}{}", format_recipe_card(&recipe)));
            }
            let res_opt = items
                .iter()
                .find(|r| r.slug.eq_ignore_ascii_case(id) || r.name.eq_ignore_ascii_case(id));
            let Some(res) = res_opt else {
                if let Some(recipe) = crate::hub::scan_recipes(vault)
                    .into_iter()
                    .find(|r| r.slug.eq_ignore_ascii_case(id) || r.name.eq_ignore_ascii_case(id))
                {
                    let slugs: Vec<String> = recipe.steps.iter().map(|s| s.resource.clone()).collect();
                    let overlay = personal_taste_overlay_for(vault, ctx, &slugs, &recipe.name);
                    return Ok(format!("{overlay}{}", format_recipe_card(&recipe)));
                }
                return Err(format!("no hub resource matching \"{id}\""));
            };
            let overlay = personal_taste_overlay(vault, ctx, res);
            if let Some(sub_q) = opt(args, "item") {
                let (sub, content) = crate::hub::read_subitem(vault, &res.slug, sub_q)?;
                return Ok(format!(
                    "{overlay}# {} / {} (`{}`)\nFile: `{}`\n\n{}",
                    res.name, sub.title, sub.name, sub.rel_path, content
                ));
            }

            let role_label = if res.role.is_empty() {
                String::new()
            } else {
                format!(" · {}", res.role)
            };
            let mut out = format!("{overlay}# {} (`{}` · {} · {}{role_label})\n{}\n", res.name, res.slug, res.kind, res.stack, res.description);
            if !res.repo.is_empty() {
                out.push_str(&format!("\nRepo: {}", res.repo));
                if !res.commit.is_empty() {
                    out.push_str(&format!(" ({})", res.commit));
                }
            }
            if !res.install_cmd.is_empty() {
                out.push_str(&format!("\nInstall: `{}`", res.install_cmd));
            }
            if !res.run_cmd.is_empty() {
                out.push_str(&format!("\nRun: `{}`", res.run_cmd));
            }
            if res.cached {
                out.push_str(&format!("\nLocal cache: `_cache/repos/{}`", res.slug));
            }
            if !res.body.is_empty() {
                out.push_str(&format!("\n\n{}", res.body));
            }
            if !res.subitems.is_empty() {
                out.push_str(&format!("\n\n## Indexed sub-items ({})\nFetch one surgically with `hub_get(\"{}\", \"<item>\")`:\n", res.subitems.len(), res.slug));
                for sub in res.subitems.iter().take(25) {
                    out.push_str(&format!("- `{}` — {}\n", sub.name, memory::clip(&sub.title, 80)));
                }
                if res.subitems.len() > 25 {
                    out.push_str(&format!("... ({} more; call `hub_search(query=\"...\", stack=\"{}\")`)\n", res.subitems.len() - 25, res.stack));
                }
            }
            Ok(out)
        }
        _ => Err(format!("unknown hub tool `{name}`")),
    }
}

fn instructions(ctx: &Ctx) -> String {
    let mut s = String::new();
    if ctx.vault.is_some() {
        s.push_str("paperRock keeps the user's central memory and skills bank: decisions, preferences, corrections, lessons, project context, and reusable skills/agents. \
            Automatically at session start call memory_briefing (pass the project name) and follow it; before architectural or UI choices, call memory_recall. \
            When the user corrects you, states a preference, makes a decision, or you learn something durable, call memory_remember (explicit=true only if they asked you to remember it), or use save-lessons when asked to capture lessons. Never store secrets. \
            Primary (pinned ★) and memory-synthesized (✦) skills in the briefing/prompts list are ready by default via get_skill/get_agent; all other library skills, agents and slash commands stay on demand — search them with list_library(query, category, kind) when a task or user request asks for specialized skills (for example data analysis or security), and load them with get_skill, get_agent or get_command. \
            For external design systems, component/motion libraries, 3D pipelines, or CLI tools, call `hub_plan(task)` first to get the ordered workflow recipe, or inspect `hub_stacks`, search with `hub_search`, and pull a single resource card or sub-item via `hub_get` on demand. ");
    }
    if ctx.has_workspace {
        s.push_str("paperRock also exposes the user's markdown notes workspace via search_notes and read_note");
        if ctx.vault.is_none() {
            s.push_str(", and any workspace skills/agents/commands via list_library, get_skill, get_agent and get_command");
        }
        s.push('.');
    }
    s.trim().to_string()
}

pub fn call_tool(ctx: &Ctx, name: &str, args: &Value) -> Value {
    let run = || -> Result<String, String> {
        if name.starts_with("memory_") {
            return match &ctx.vault {
                Some(v) => memory_call(v, ctx, name, args),
                None => Err("no memory vault is connected (start the server with --vault)".into()),
            };
        }
        if name.starts_with("hub_") {
            return match &ctx.vault {
                Some(v) => hub_call(v, ctx, name, args),
                None => Err("no memory vault is connected (start the server with --vault)".into()),
            };
        }
        match name {
            "list_library" => {
                if ctx.vault.is_none() && !ctx.has_workspace {
                    return Err("neither a memory vault nor a workspace is connected".into());
                }
                let kind = opt(args, "kind");
                if let Some(k) = kind.filter(|k| !library::is_kind(k)) {
                    return Err(format!("unknown kind \"{k}\"; use skills, agents or commands"));
                }
                let query = opt(args, "query");
                let category = opt(args, "category");
                let mut items = library_items(ctx);
                items.sort_by(|a, b| {
                    b.pinned
                        .cmp(&a.pinned)
                        .then(b.synthesized.cmp(&a.synthesized))
                        .then(a.kind.cmp(&b.kind))
                        .then(a.name.cmp(&b.name))
                });
                if items.is_empty() {
                    return Ok("(the library is empty)".into());
                }
                let res = library::search(&items, kind, query, category);
                if res.unknown_category {
                    return Ok(format!(
                        "no {} in category \"{}\". Categories: {}",
                        kind.unwrap_or("items"),
                        category.unwrap_or_default(),
                        library::categories(&items, kind).join(", ")
                    ));
                }
                let line = |i: &library::Item| format!("{} {} - {}", library::singular(&i.kind), i.name, i.description);
                const LIMIT: usize = 60;
                let mut lines: Vec<String> = res.full.iter().take(LIMIT).map(|i| line(i)).collect();
                let mut shown = lines.len();
                if query.is_some() && !res.partial.is_empty() && shown < LIMIT {
                    if !lines.is_empty() {
                        lines.push("-- partial matches --".into());
                    }
                    for i in res.partial.iter().take(LIMIT - shown) {
                        lines.push(line(i));
                        shown += 1;
                    }
                }
                let total = res.full.len() + if query.is_some() { res.partial.len() } else { 0 };
                if total > shown {
                    lines.push(format!("... ({} more not shown; pass `query`, `category` or `kind` to narrow)", total - shown));
                }
                if lines.is_empty() {
                    return Ok(format!(
                        "nothing in the library matches{}. Try fewer or broader words, or a category: {}",
                        query.map(|q| format!(" \"{q}\"")).unwrap_or_default(),
                        library::categories(&items, kind).join(", ")
                    ));
                }
                return Ok(lines.join("\n"));
            }
            "get_skill" | "get_agent" | "get_command" => {
                if ctx.vault.is_none() && !ctx.has_workspace {
                    return Err("neither a memory vault nor a workspace is connected".into());
                }
                let kind = match name {
                    "get_skill" => "skills",
                    "get_command" => "commands",
                    _ => "agents",
                };
                let wanted = arg(args, "name")?.trim().trim_start_matches('/');
                let items = library_items(ctx);
                let task = args.get("task").or_else(|| args.get("arguments")).and_then(|v| v.as_str());
                return match library::find(&items, kind, wanted) {
                    Some(i) => Ok(library::instructions(i, task)),
                    None => {
                        let label = library::singular(kind);
                        // another kind with that name is a common mix-up (e.g. a command asked for as a skill)
                        if let Some(other) = items.iter().find(|i| i.name == wanted) {
                            return Err(format!("no {label} named \"{wanted}\", but there is a {} with that name: call `{}`", library::singular(&other.kind), getter(&other.kind)));
                        }
                        let all: Vec<&str> = items.iter().filter(|i| i.kind == kind).map(|i| i.name.as_str()).collect();
                        if all.len() <= 20 {
                            let avail = if all.is_empty() { "none".to_string() } else { all.join(", ") };
                            return Err(format!("no {label} named \"{wanted}\" (available: {avail})"));
                        }
                        let close: Vec<&str> = library::search(&items, Some(kind), Some(wanted), None)
                            .full
                            .into_iter()
                            .chain(library::search(&items, Some(kind), Some(wanted), None).partial)
                            .take(8)
                            .map(|i| i.name.as_str())
                            .collect();
                        Err(if close.is_empty() {
                            format!("no {label} named \"{wanted}\"; search with list_library(query=..., kind=\"{kind}\")")
                        } else {
                            format!("no {label} named \"{wanted}\" (closest: {})", close.join(", "))
                        })
                    }
                };
            }
            _ => {}
        }
        if !ctx.has_workspace {
            return Err(format!("`{name}` needs a workspace; this server was started with a memory vault only"));
        }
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
            if let Some(cname) = msg.pointer("/params/clientInfo/name").and_then(|v| v.as_str()) {
                let clean: String = cname.trim().chars().take(48).collect();
                if !clean.is_empty() {
                    *ctx.client_name.lock().unwrap() = clean;
                }
            }
            let asked = msg.pointer("/params/protocolVersion").and_then(|v| v.as_str()).unwrap_or("");
            let version = if SUPPORTED.contains(&asked) { asked } else { SUPPORTED[0] };
            reply(json!({
                "protocolVersion": version,
                "capabilities": {"tools": {}, "prompts": {}, "resources": {}},
                "serverInfo": {"name": "paperrock", "version": env!("CARGO_PKG_VERSION")},
                "instructions": instructions(ctx)
            }))
        }
        "ping" => reply(json!({})),
        "tools/list" => reply(json!({"tools": tool_defs(ctx)})),
        "prompts/list" => {
            let mut prompts: Vec<Value> = advertised_library_items(ctx)
                .iter()
                .map(|i| {
                    json!({"name": prompt_name(i), "title": i.name, "description": i.description,
                        "arguments": [{"name": "task", "description": "What you want done (optional)", "required": false}]})
                })
                .collect();
            if ctx.vault.is_some() {
                prompts.push(json!({"name": "memory-briefing", "title": "Memory briefing", "description": "What paperRock remembers about the user and this project",
                    "arguments": [{"name": "project", "description": "Project name (optional)", "required": false}]}));
                prompts.push(json!({"name": "save-lessons", "title": "Save lessons from this session", "description": "Turn this session's mistakes and corrections into saved lessons with triggers"}));
            }
            reply(json!({"prompts": prompts}))
        }
        "prompts/get" => {
            let wanted = msg.pointer("/params/name").and_then(|v| v.as_str()).unwrap_or("");
            if let (Some(_), "save-lessons") = (&ctx.vault, wanted) {
                return reply(json!({"description": "Save lessons from this session", "messages": [{"role": "user", "content": {"type": "text", "text": memory::lessons_prompt()}}]}));
            }
            if let (Some(v), "memory-briefing") = (&ctx.vault, wanted) {
                let project = msg.pointer("/params/arguments/project").and_then(|p| p.as_str()).filter(|p| !p.is_empty());
                let domain = msg.pointer("/params/arguments/domain").and_then(|p| p.as_str()).filter(|p| !p.is_empty());
                let text = render_briefing(v, ctx, project, domain);
                return reply(json!({"description": "Memory briefing", "messages": [{"role": "user", "content": {"type": "text", "text": text}}]}));
            }
            let items = library_items(ctx);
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
            let mut resources: Vec<Value> = advertised_library_items(ctx)
                .iter()
                .map(|i| json!({"uri": resource_uri(i), "name": prompt_name(i), "title": i.name, "description": i.description, "mimeType": "text/markdown"}))
                .collect();
            if ctx.vault.is_some() {
                resources.push(json!({"uri": MEMORY_URI, "name": "memory-briefing", "title": "Memory briefing", "description": "What paperRock remembers about the user", "mimeType": "text/markdown"}));
            }
            reply(json!({"resources": resources}))
        }
        "resources/read" => {
            let uri = msg.pointer("/params/uri").and_then(|v| v.as_str()).unwrap_or("");
            if let (Some(v), true) = (&ctx.vault, uri == MEMORY_URI) {
                return reply(json!({"contents": [{"uri": uri, "mimeType": "text/markdown", "text": render_briefing(v, ctx, None, None)}]}));
            }
            match library_items(ctx).iter().find(|i| resource_uri(i) == uri) {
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

#[derive(Debug, Default, PartialEq)]
pub struct Cli {
    pub workspace: Option<String>,
    pub vault: Option<String>,
    pub allow_write: bool,
    pub local: bool,
    /// print the memory briefing to stdout and exit (for a Claude Code SessionStart hook)
    pub briefing: bool,
    pub project: Option<String>,
    /// run as a Claude Code SessionStart hook: read the hook JSON from stdin, derive the project from its `cwd`,
    /// print the briefing, and never fail loudly (a broken hook must not get in the way of starting a session)
    pub hook: bool,
    /// run as a Claude Code UserPromptSubmit hook
    pub prompt_hook: bool,
    /// run as a Claude Code PreToolUse hook
    pub tool_hook: bool,
    /// CLI whisper query for the local-only band ("<prompt text>")
    pub whisper: Option<String>,
    pub file: Option<String>,
    pub command: Option<String>,
    pub session: Option<String>,
    /// run a review action run by a person (e.g. from a Claude Code mod's buttons), never an MCP tool:
    /// "inbox" | "approve" | "reject" | "undo-approve" | "undo-reject" | "mark-reviewed", with the memory id if any
    pub review: Option<(String, Option<String>)>,
    /// Offline-reindex all cached Engineering Hub repos, classify into 4 stacks, and bootstrap workflow recipes
    pub hub_organize: bool,
}

pub fn parse_args(args: &[String]) -> Result<Cli, String> {
    let mut cli = Cli::default();
    let mut it = args.iter();
    while let Some(a) = it.next() {
        let mut value = |flag: &str| it.next().cloned().ok_or_else(|| format!("{flag} needs a value"));
        match a.as_str() {
            "--allow-write" => cli.allow_write = true,
            "--briefing" => cli.briefing = true,
            "--hub-organize" => cli.hub_organize = true,
            "--hook" => {
                cli.hook = true;
                cli.briefing = true;
            }
            "--prompt-hook" => cli.prompt_hook = true,
            "--tool-hook" => cli.tool_hook = true,
            "--whisper" => cli.whisper = Some(value("--whisper")?),
            "--file" => cli.file = Some(value("--file")?),
            "--command" => cli.command = Some(value("--command")?),
            "--session" => cli.session = Some(value("--session")?),
            "--workspace" => cli.workspace = Some(value("--workspace")?),
            "--inbox" => cli.review = Some(("inbox".into(), None)),
            "--mark-reviewed" => cli.review = Some(("mark-reviewed".into(), None)),
            f @ ("--approve" | "--reject" | "--undo-approve" | "--undo-reject") => cli.review = Some((f[2..].to_string(), Some(value(f)?))),
            "--vault" => cli.vault = Some(value("--vault")?),
            "--project" => cli.project = Some(value("--project")?),
            "--trust" => match value("--trust")?.as_str() {
                "local" => cli.local = true,
                "cloud" => cli.local = false,
                other => return Err(format!("--trust must be local or cloud, not {other}")),
            },
            f if f.starts_with("--") => return Err(format!("unknown option {f}")),
            dir if cli.workspace.is_none() => cli.workspace = Some(dir.to_string()),
            extra => return Err(format!("unexpected argument {extra}")),
        }
    }
    Ok(cli)
}

/// Run one review action and describe the result as JSON (for the Claude Code mod). The inbox listing
/// holds the pending proposals, what changed since the last review and the reminder state.
pub fn review_action(vault: &Path, action: &str, id: Option<&str>) -> (Value, i32) {
    let done = |r: Result<(), String>| match r {
        Ok(()) => (json!({ "ok": true }), 0),
        Err(e) => (json!({ "ok": false, "error": e }), 1),
    };
    let id = id.unwrap_or_default();
    match action {
        "inbox" => {
            let l = memory::list_all(vault);
            (json!({ "ok": true, "inbox": l.inbox, "digest": memory::digest(vault) }), 0)
        }
        "approve" => done(memory::approve(vault, id)),
        "reject" => done(memory::reject(vault, id)),
        "undo-approve" => done(memory::unapprove(vault, id)),
        "undo-reject" => done(memory::unreject(vault, id)),
        "mark-reviewed" => done(memory::mark_reviewed(vault)),
        other => (json!({ "ok": false, "error": format!("unknown action {other}") }), 2),
    }
}

/// The project name for a hook invocation: the folder name of the session's working directory.
pub fn project_from_hook_input(input: &str) -> Option<String> {
    let v: Value = serde_json::from_str(input.trim()).ok()?;
    let cwd = v.get("cwd")?.as_str()?;
    cwd.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().filter(|s| !s.is_empty()).map(String::from)
}

fn cwd_project(v: &Value) -> Option<String> {
    let cwd = v.get("cwd")?.as_str()?;
    cwd.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().filter(|s| !s.is_empty()).map(String::from)
}

/// Hook envelope for `UserPromptSubmit` / `PreToolUse`. Never emits `permissionDecision`.
pub fn hook_output(event_name: &str, context: &str) -> Option<Value> {
    if context.trim().is_empty() {
        return None;
    }
    Some(json!({
        "hookSpecificOutput": {
            "hookEventName": event_name,
            "additionalContext": context
        }
    }))
}

fn fallback_workspace() -> Option<PathBuf> {
    let dir = semantic_memory::app_config_dir()?;
    let text = fs::read_to_string(dir.join("memory-settings.json")).ok()?;
    let v: Value = serde_json::from_str(&text).ok()?;
    v.get("last_workspace").and_then(|s| s.as_str()).filter(|s| !s.trim().is_empty()).map(PathBuf::from)
}

pub fn run_cli(args: &[String]) -> i32 {
    const USAGE: &str = "usage: paperrock-mcp [<workspace-folder>] [--vault <memory-folder>] [--allow-write] [--trust local|cloud]\n       paperrock-mcp --vault <memory-folder> --briefing [--project <name>] [--trust local|cloud]\n       paperrock-mcp --vault <memory-folder> --hub-organize\n       paperrock-mcp --vault <memory-folder> --inbox | --approve <id> | --reject <id> | --undo-approve <id> | --undo-reject <id> | --mark-reviewed";
    let cli = match parse_args(args) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("{e}\n{USAGE}");
            return 2;
        }
    };
    if cli.workspace.is_none() && cli.vault.is_none() {
        eprintln!("{USAGE}");
        return 2;
    }
    let is_hook_mode = cli.hook || cli.prompt_hook || cli.tool_hook;
    let vault = cli.vault.as_deref().map(PathBuf::from);
    if let Some(v) = vault.as_ref().filter(|_| !is_hook_mode) {
        if !v.join("_vault.yaml").is_file() {
            eprintln!("not a paperRock memory vault (no _vault.yaml): {}", v.display());
            return 2;
        }
    }
    if cli.prompt_hook {
        let Some(v) = vault.as_ref().filter(|v| v.join("_vault.yaml").is_file()) else { return 0 };
        let mut input = String::new();
        let _ = std::io::Read::read_to_string(&mut std::io::stdin().lock(), &mut input);
        let Ok(payload) = serde_json::from_str::<Value>(input.trim()) else { return 0 };
        let prompt = payload.get("prompt").and_then(|p| p.as_str()).unwrap_or("");
        if prompt.trim().is_empty() {
            return 0;
        }
        let session = payload.get("session_id").and_then(|s| s.as_str()).or(cli.session.as_deref());
        let project = cli.project.clone().or_else(|| cwd_project(&payload));
        let ws = cli.workspace.as_deref().map(PathBuf::from).or_else(fallback_workspace);
        let res = nudge::evaluate_prompt(v, ws.as_deref(), cli.local, project.as_deref(), prompt, session, true, true);
        if let Some(out) = hook_output("UserPromptSubmit", &res.context) {
            println!("{out}");
        }
        return 0;
    }
    if cli.tool_hook {
        let Some(v) = vault.as_ref().filter(|v| v.join("_vault.yaml").is_file()) else { return 0 };
        let mut input = String::new();
        let _ = std::io::Read::read_to_string(&mut std::io::stdin().lock(), &mut input);
        let Ok(payload) = serde_json::from_str::<Value>(input.trim()) else { return 0 };
        let tool_name = payload.get("tool_name").and_then(|t| t.as_str()).unwrap_or("");
        let tool_input = payload.get("tool_input").unwrap_or(&Value::Null);
        let file_path = tool_input
            .get("file_path")
            .or_else(|| tool_input.get("notebook_path"))
            .or_else(|| tool_input.get("path"))
            .and_then(|s| s.as_str());
        let command = tool_input.get("command").and_then(|s| s.as_str());
        let session = payload.get("session_id").and_then(|s| s.as_str()).or(cli.session.as_deref());
        let project = cli.project.clone().or_else(|| cwd_project(&payload));
        let res = nudge::evaluate_tool(v, cli.local, project.as_deref(), tool_name, file_path, command, session, true);
        if let Some(out) = hook_output("PreToolUse", &res.context) {
            println!("{out}");
        }
        return 0;
    }
    if let Some(prompt_text) = &cli.whisper {
        let Some(v) = &vault else {
            println!("{}", json!({"ok": false, "error": "--whisper needs --vault"}));
            return 2;
        };
        let w = nudge::evaluate_whisper(
            v,
            cli.project.as_deref(),
            prompt_text,
            cli.file.as_deref(),
            cli.command.as_deref(),
            cli.session.as_deref(),
            true,
        );
        println!("{}", json!({"ok": true, "whisper": w}));
        return 0;
    }
    if cli.hook {
        let Some(v) = &vault else { return 0 };
        if !v.join("_vault.yaml").is_file() {
            eprintln!("paperrock memory vault not found: {}", v.display());
            return 0;
        }
        let project = cli.project.clone().or_else(|| {
            let mut input = String::new();
            std::io::Read::read_to_string(&mut std::io::stdin().lock(), &mut input).ok()?;
            project_from_hook_input(&input)
        });
        print!("{}", memory::briefing(v, cli.local, project.as_deref(), 6000));
        return 0;
    }
    if let Some((action, id)) = &cli.review {
        let Some(v) = &vault else {
            eprintln!("review actions need --vault
{USAGE}");
            return 2;
        };
        let (out, code) = review_action(v, action, id.as_deref());
        println!("{out}");
        return code;
    }
    if cli.briefing {
        let Some(v) = &vault else {
            eprintln!("--briefing needs --vault\n{USAGE}");
            return 2;
        };
        print!("{}", memory::briefing(v, cli.local, cli.project.as_deref(), 6000));
        return 0;
    }
    if cli.hub_organize {
        let Some(v) = &vault else {
            eprintln!("--hub-organize needs --vault\n{USAGE}");
            return 2;
        };
        match crate::hub::reindex_all(v, true).and_then(|res| {
            let recipes = crate::hub::bootstrap_recipes(v)?;
            Ok((res, recipes))
        }) {
            Ok((res, recipes)) => {
                let stacks = crate::hub::stacks(v);
                println!("{}", json!({
                    "ok": true,
                    "reindexed": res.len(),
                    "stacks": stacks,
                    "recipes": recipes.iter().map(|r| r.slug.as_str()).collect::<Vec<_>>(),
                }));
                return 0;
            }
            Err(e) => {
                eprintln!("{e}");
                return 1;
            }
        }
    }
    let mut ctx = Ctx::new(PathBuf::new(), cli.allow_write);
    if let Some(dir) = &cli.workspace {
        let root = Path::new(dir);
        if !root.is_dir() {
            eprintln!("not a directory: {dir}");
            return 2;
        }
        ctx.root = root.to_path_buf();
    } else {
        ctx.has_workspace = false;
    }
    ctx.vault = vault;
    ctx.local_client = cli.local;
    ctx.semantic = true;
    eprintln!(
        "paperrock-mcp: workspace {}, memory {} ({}, {} client)",
        cli.workspace.as_deref().unwrap_or("none"),
        cli.vault.as_deref().unwrap_or("none"),
        if cli.allow_write { "read/write" } else { "read-only" },
        if cli.local { "local" } else { "cloud" }
    );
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
        Ctx::new(d, allow_write)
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
        assert_eq!(tool_text_of(&c, "list_library", json!({"query":"pdf"})), "skill pdf - Work with PDF files");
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
        assert!(!r["result"]["instructions"].as_str().unwrap().contains("memory_briefing"), "no vault, no memory instructions");
    }

    fn with_vault(name: &str, mode: &str, local: bool) -> Ctx {
        let mut c = setup(name, false);
        let v = c.root.join("vault");
        memory::init_vault(&v).unwrap();
        memory::set_mode(&v, mode).unwrap();
        c.vault = Some(v);
        c.local_client = local;
        c
    }

    fn call(c: &Ctx, name: &str, args: Value) -> Value {
        rpc(c, json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args}}))
    }

    #[test]
    fn library_search_commands_and_helpful_misses_over_rpc() {
        let c = with_vault("libsearch", "auto", false);
        let v = c.vault.clone().unwrap();
        let save = |kind: &str, name: &str, desc: &str, cat: &str| {
            library::save_vault_item_full(&v, kind, name, desc, "Do the work. Input: $ARGUMENTS", &[], "", &[], "user", "", "", cat, false, Some("[path]"))
                .unwrap();
        };
        save("skills", "senior-data-scientist", "Statistical modeling and predictive analytics", "Data & Research");
        save("skills", "data-scientist", "Handles complex data analysis and modeling", "Data & Research");
        save("skills", "analytics-tracking", "Set up GA4 and data quality tracking", "Data & Research");
        save("skills", "data-quality-auditor", "Profile datasets for completeness", "Data & Research");
        save("skills", "code-review-excellence", "Effective code review practices", "Architecture & Review");
        save("agents", "cs-data-analyst", "Analyses data for the team", "Data & Research");
        save("commands", "a11y-audit", "Scan a frontend project for WCAG issues", "UI & Design");

        // separate words, ranked; noise words like "skills" are ignored
        let out = tool_text_of(&c, "list_library", json!({"query": "data analysis skills"}));
        let first_lines: Vec<&str> = out.lines().take(3).collect();
        assert!(first_lines.iter().any(|l| l.contains("skill data-scientist")), "{out}");
        assert!(!first_lines.iter().any(|l| l.contains("analytics-tracking")), "exact words beat loose ones: {out}");
        assert!(out.contains("cs-data-analyst") && out.contains("data-quality-auditor"), "{out}");
        // "excel" must not pull in "excellence"
        assert!(!tool_text_of(&c, "list_library", json!({"query": "excel"})).contains("code-review-excellence"));
        // commands are listed and loadable, with $ARGUMENTS filled in
        assert!(tool_text_of(&c, "list_library", json!({"kind": "commands"})).starts_with("command a11y-audit"));
        let cmd = tool_text_of(&c, "get_command", json!({"name": "/a11y-audit", "arguments": "./src"}));
        assert!(cmd.starts_with("Run the command \"/a11y-audit\"") && cmd.contains("Arguments: [path]") && cmd.contains("Input: ./src"), "{cmd}");
        // wrong kind points at the right getter; unknown category lists the real ones
        let wrong = call_tool(&c, "get_skill", &json!({"name": "a11y-audit"}));
        assert!(wrong["content"][0]["text"].as_str().unwrap().contains("get_command"));
        let cat = tool_text_of(&c, "list_library", json!({"category": "Data & Analytics"}));
        assert!(cat.contains("Categories:") && cat.contains("Data & Research"), "{cat}");
        let names: Vec<String> = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}))["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap().to_string())
            .collect();
        assert!(names.contains(&"get_command".to_string()));
    }

    #[test]
    fn memory_tools_save_recall_and_brief_over_rpc() {
        let c = with_vault("mem", "auto", false);
        let tools = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}));
        let names: Vec<&str> = tools["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        for n in ["memory_briefing", "memory_recall", "memory_remember", "memory_confirm", "memory_forget", "read_note"] {
            assert!(names.contains(&n), "{n} should be listed");
        }

        let saved = call(&c, "memory_remember", json!({"name": "Dark mode", "type": "preference", "description": "Prefers dark UIs", "body": "Because late-night work.", "tags": ["ui"], "explicit": true}));
        assert!(tool_text(&saved).contains("saved memory \"dark-mode\""));
        assert!(tool_text(&call(&c, "memory_briefing", json!({}))).contains("Dark mode"));
        assert!(tool_text(&call(&c, "memory_recall", json!({"query": "late night"}))).contains("Because late-night work."));
        assert!(tool_text(&call(&c, "memory_confirm", json!({"name": "dark mode"}))).contains("confirmed"));

        let similar = call(&c, "memory_remember", json!({"name": "Dark mode UI", "type": "preference", "description": "Prefers dark UIs", "body": "dup"}));
        assert_eq!(similar["result"]["isError"], true);
        assert!(tool_text(&similar).contains("similar memory already exists"));
        let secret = call(&c, "memory_remember", json!({"name": "Key", "type": "lesson", "description": "d", "body": "password=hunter2hunter2"}));
        assert_eq!(secret["result"]["isError"], true);
        let bad = call(&c, "memory_remember", json!({"name": "x"}));
        assert_eq!(bad["result"]["isError"], true);

        assert!(tool_text(&call(&c, "memory_forget", json!({"name": "dark mode"}))).contains("forgot"));
        assert!(tool_text(&call(&c, "memory_briefing", json!({}))).contains("no memories yet"));
    }

    #[test]
    fn observed_memories_wait_in_the_inbox_and_cloud_clients_cannot_read_local_only() {
        let c = with_vault("memtrust", "balanced", false);
        let queued = call(&c, "memory_remember", json!({"name": "Likes tabs", "type": "preference", "description": "Tabs over spaces", "body": "Seen twice."}));
        assert!(tool_text(&queued).contains("waiting in the user's inbox"));
        assert!(tool_text(&call(&c, "memory_briefing", json!({}))).contains("no memories yet"), "proposals are not active");

        call(&c, "memory_remember", json!({"name": "Works late", "type": "profile", "description": "Night owl", "body": "Mentioned it.", "explicit": true}));
        assert!(!tool_text(&call(&c, "memory_briefing", json!({}))).contains("Works late"));
        assert!(tool_text(&call(&c, "memory_briefing", json!({}))).contains("1 memories withheld"));

        let mut local = with_vault("memtrust-local", "balanced", true);
        local.vault = c.vault.clone();
        assert!(tool_text(&call(&local, "memory_briefing", json!({}))).contains("Works late"));
    }

    #[test]
    fn vault_only_server_hides_notes_tools_and_serves_vault_skills_with_client_attribution() {
        let mut c = with_vault("vonly", "auto", false);
        c.has_workspace = false;
        let vault = c.vault.clone().unwrap();
        library::save_vault_item(
            &vault,
            "skills",
            "pwa-offline",
            "Offline-first caching strategy",
            "Register a service worker and stale-while-revalidate cache.",
            &[],
            "",
            &["pwa".into()],
            "user",
        )
        .unwrap();

        let init = rpc(
            &c,
            json!({"jsonrpc":"2.0","id":5,"method":"initialize","params":{"clientInfo":{"name":"antigravity"}}}),
        );
        assert!(init["result"]["instructions"].as_str().unwrap().contains("memory_briefing"));
        assert!(init["result"]["instructions"].as_str().unwrap().contains("list_library"));

        let tools = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}));
        let names: Vec<&str> = tools["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert!(names.contains(&"memory_briefing") && names.contains(&"list_library") && names.contains(&"get_skill") && !names.contains(&"read_note"));
        assert_eq!(call(&c, "read_note", json!({"path": "a.md"}))["result"]["isError"], true);

        assert_eq!(tool_text_of(&c, "list_library", json!({})), "skill pwa-offline - Offline-first caching strategy");
        assert!(tool_text_of(&c, "get_skill", json!({"name":"pwa-offline"})).contains("stale-while-revalidate"));
        let briefing_text = tool_text_of(&c, "memory_briefing", json!({}));
        assert!(
            briefing_text.contains("## On-demand skills library") && !briefing_text.contains("[skill] pwa-offline"),
            "regular unpinned skills stay on demand by default"
        );
        assert!(
            tool_text_of(&c, "memory_briefing", json!({"domain": "pwa"})).contains("[skill] pwa-offline"),
            "domain-focused briefing surfaces matching on-demand skill"
        );

        // Pinned skill appears before synthesized skill in briefing, and category filter narrows list_library
        library::save_vault_item_with_source(
            &vault,
            "skills",
            "zzz-pinned",
            "Always first security check",
            "Verify auth.",
            &[],
            "",
            &["security".into()],
            "user",
            "",
            "",
            "Security & Compliance",
            true,
        )
        .unwrap();
        // Synthesized unpinned skill ranks between pinned skills and regular external skills in briefing,
        // and `list_library(category="synthesized")` filters to it.
        library::save_vault_item_with_source(
            &vault,
            "skills",
            "zzz-synth-craft",
            "Grown from captured lessons",
            "Check memory conventions first.",
            &[],
            "",
            &[],
            "synthesized",
            "",
            "",
            "General",
            false,
        )
        .unwrap();
        let brief_with_pin = tool_text_of(&c, "memory_briefing", json!({}));
        let pos_pin = brief_with_pin.find("★ zzz-pinned").expect("pinned skill shown with star");
        let pos_synth = brief_with_pin.find("✦ zzz-synth-craft").expect("synthesized skill shown with sparkle");
        assert!(pos_pin < pos_synth, "priority order: pinned -> synthesized");
        assert!(!brief_with_pin.contains("[skill] pwa-offline") && brief_with_pin.contains("On-demand library: 1 additional"));
        assert_eq!(
            tool_text_of(&c, "list_library", json!({"category": "security"})),
            "skill zzz-pinned - Always first security check"
        );
        assert_eq!(
            tool_text_of(&c, "list_library", json!({"category": "synthesized"})),
            "skill zzz-synth-craft - Grown from captured lessons"
        );

        let prompts = rpc(&c, json!({"jsonrpc":"2.0","id":2,"method":"prompts/list"}));
        let prompt_names: Vec<&str> = prompts["result"]["prompts"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap()).collect();
        assert!(
            prompt_names.contains(&"skill-zzz-pinned")
                && prompt_names.contains(&"skill-zzz-synth-craft")
                && prompt_names.contains(&"memory-briefing")
                && prompt_names.contains(&"save-lessons")
                && !prompt_names.contains(&"skill-pwa-offline")
        );

        let res = rpc(&c, json!({"jsonrpc":"2.0","id":6,"method":"resources/list"}));
        let uris: Vec<&str> = res["result"]["resources"].as_array().unwrap().iter().map(|r| r["uri"].as_str().unwrap()).collect();
        assert!(
            uris.contains(&"paperrock://skills/zzz-pinned")
                && uris.contains(&"paperrock://skills/zzz-synth-craft")
                && uris.contains(&"paperrock://memory/briefing")
                && !uris.contains(&"paperrock://skills/pwa-offline")
        );

        // clientInfo.name is automatically stamped as origin, and linked skills surface in recall
        call(
            &c,
            "memory_remember",
            json!({
                "name": "Prefer tokens",
                "type": "decision",
                "description": "Use CSS tokens",
                "body": "Consistency across themes.",
                "linked": ["skill:pwa-offline"],
                "explicit": true
            }),
        );
        let saved = memory::scan(&vault).into_iter().find(|m| m.slug == "prefer-tokens").unwrap();
        assert_eq!(saved.origin, "antigravity");
        assert_eq!(saved.linked, ["skill:pwa-offline"]);

        let recall_text = tool_text_of(&c, "memory_recall", json!({"query": "CSS tokens"}));
        assert!(recall_text.contains("## Recommended skills & agents") && recall_text.contains("pwa-offline"));

        // Domain briefing highlights domain focus and contradiction warning flags opposing guidance
        call(
            &c,
            "memory_remember",
            json!({
                "name": "Tabs over spaces",
                "type": "preference",
                "description": "Always prefer tabs over spaces",
                "body": "Use tabs in source files.",
                "scope": "domain:formatting",
                "explicit": true
            }),
        );
        let domain_brief = tool_text_of(&c, "memory_briefing", json!({"domain": "formatting"}));
        assert!(domain_brief.contains("Focus domain: formatting") && domain_brief.contains("Tabs over spaces"));

        let conflict_reply = tool_text_of(
            &c,
            "memory_remember",
            json!({
                "name": "Spaces over tabs",
                "type": "preference",
                "description": "Use spaces instead of tabs",
                "body": "Use 2 spaces.",
                "scope": "domain:formatting",
                "explicit": true
            }),
        );
        assert!(conflict_reply.contains("possible contradiction") && conflict_reply.contains("tabs-over-spaces"));

        let lp = rpc(&c, json!({"jsonrpc":"2.0","id":9,"method":"prompts/get","params":{"name":"save-lessons"}}));
        assert!(lp["result"]["messages"][0]["content"]["text"].as_str().unwrap().contains("trigger"));
        let p = rpc(&c, json!({"jsonrpc":"2.0","id":3,"method":"prompts/get","params":{"name":"memory-briefing"}}));
        assert!(p["result"]["messages"][0]["content"]["text"].as_str().unwrap().contains("memory briefing"));
        let r = rpc(&c, json!({"jsonrpc":"2.0","id":4,"method":"resources/read","params":{"uri":"paperrock://memory/briefing"}}));
        assert!(r["result"]["contents"][0]["text"].as_str().unwrap().contains("paperRock memory briefing"));
    }

    #[test]
    fn memory_tools_without_a_vault_report_it() {
        let c = setup("novault", false);
        assert_eq!(call(&c, "memory_briefing", json!({}))["result"]["isError"], true);
        let tools = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}));
        assert!(!tools["result"]["tools"].as_array().unwrap().iter().any(|t| t["name"].as_str().unwrap().starts_with("memory_")));
    }

    #[test]
    fn hook_input_gives_the_project_name() {
        assert_eq!(project_from_hook_input(r#"{"session_id":"x","cwd":"C:\\Prj\\paperRock","hook_event_name":"SessionStart"}"#).as_deref(), Some("paperRock"));
        assert_eq!(project_from_hook_input(r#"{"cwd":"/home/me/app/"}"#).as_deref(), Some("app"));
        assert_eq!(project_from_hook_input("not json"), None);
        assert_eq!(project_from_hook_input("{}"), None);
        assert_eq!(project_from_hook_input(r#"{"cwd":"/"}"#), None);
    }

    #[test]
    fn command_line_parsing() {
        let a = |v: &[&str]| parse_args(&v.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        let c = a(&["C:/ws", "--vault", "C:/mem", "--allow-write", "--trust", "local"]).unwrap();
        assert_eq!((c.workspace.as_deref(), c.vault.as_deref(), c.allow_write, c.local), (Some("C:/ws"), Some("C:/mem"), true, true));
        let c = a(&["--vault", "C:/mem", "--briefing", "--project", "paperRock"]).unwrap();
        assert!(c.workspace.is_none() && c.briefing && c.project.as_deref() == Some("paperRock") && !c.local);
        assert!(a(&["--vault"]).is_err());
        assert!(a(&["--trust", "maybe"]).is_err());
        assert!(a(&["--bogus"]).is_err());
        let h = a(&["--vault", "C:/mem", "--hook"]).unwrap();
        assert!(h.hook && h.briefing);
        let p = a(&["--vault", "C:/mem", "--workspace", "C:/ws", "--prompt-hook", "--trust", "local"]).unwrap();
        assert!(p.prompt_hook && p.local && p.workspace.as_deref() == Some("C:/ws"));
        let t = a(&["--vault", "C:/mem", "--tool-hook"]).unwrap();
        assert!(t.tool_hook);
        let w = a(&["--vault", "C:/mem", "--whisper", "design", "--file", "a.css", "--command", "git status", "--session", "s1"]).unwrap();
        assert_eq!((w.whisper.as_deref(), w.file.as_deref(), w.command.as_deref(), w.session.as_deref()), (Some("design"), Some("a.css"), Some("git status"), Some("s1")));
        assert!(a(&["one", "two"]).is_err());

        assert!(hook_output("PreToolUse", "").is_none());
        let out = hook_output("PreToolUse", "Check tests").unwrap();
        assert_eq!(out["hookSpecificOutput"]["hookEventName"], "PreToolUse");
        assert_eq!(out["hookSpecificOutput"]["additionalContext"], "Check tests");
        assert!(out["hookSpecificOutput"].get("permissionDecision").is_none(), "PreToolUse must never emit permissionDecision");
    }

    #[test]
    fn review_actions_run_from_the_command_line() {
        let cli = parse_args(&["--vault".into(), "v".into(), "--approve".into(), "a-b".into()]).unwrap();
        assert_eq!(cli.review, Some(("approve".into(), Some("a-b".into()))));
        assert!(parse_args(&["--reject".into()]).is_err());
        assert_eq!(parse_args(&["--inbox".into()]).unwrap().review, Some(("inbox".into(), None)));

        let v = std::env::temp_dir().join(format!("paperrock-review-{}", std::process::id()));
        let _ = fs::remove_dir_all(&v);
        memory::init_vault(&v).unwrap();
        memory::set_mode(&v, "review").unwrap();
        let req = memory::Req { name: "Likes tea".into(), description: "Tea over coffee".into(), body: "Tea.".into(), mtype: "preference".into(), origin: "test".into(), ..Default::default() };
        memory::remember(&v, req).unwrap();
        let (out, code) = review_action(&v, "inbox", None);
        assert_eq!(code, 0);
        assert_eq!(out["inbox"][0]["proposal"]["slug"], "likes-tea");
        assert_eq!(out["digest"]["inbox"], 1);
        assert_eq!(review_action(&v, "approve", Some("likes-tea")).1, 0);
        assert_eq!(review_action(&v, "undo-approve", Some("likes-tea")).1, 0);
        assert_eq!(review_action(&v, "reject", Some("likes-tea")).1, 0);
        let (err, code) = review_action(&v, "reject", Some("likes-tea"));
        assert_eq!((code, err["ok"].clone()), (1, json!(false)));
        assert_eq!(review_action(&v, "undo-reject", Some("likes-tea")).1, 0);
        assert_eq!(review_action(&v, "explode", None).1, 2);
        let _ = fs::remove_dir_all(&v);
    }

    #[test]
    fn large_library_only_advertises_pinned_and_synthesized_in_prompts_and_resources() {
        let mut c = with_vault("large-lib", "auto", false);
        c.has_workspace = false;
        let vault = c.vault.clone().unwrap();

        for i in 0..25 {
            library::save_vault_item_with_source(
                &vault,
                "skills",
                &format!("imported-{i:02}"),
                &format!("Imported helper {i}"),
                "Follow steps.",
                &[],
                "",
                &[],
                "imported",
                "",
                "",
                "General",
                false,
            )
            .unwrap();
        }
        library::save_vault_item_with_source(
            &vault,
            "skills",
            "core-pinned",
            "Pinned rule",
            "Pinned instructions.",
            &[],
            "",
            &[],
            "imported",
            "",
            "",
            "General",
            true,
        )
        .unwrap();
        library::save_vault_item_with_source(
            &vault,
            "skills",
            "my-synth",
            "Synthesized rule",
            "Synth instructions.",
            &[],
            "",
            &[],
            "synthesized",
            "",
            "",
            "General",
            false,
        )
        .unwrap();

        let prompts = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"prompts/list"}));
        let pnames: Vec<&str> = prompts["result"]["prompts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["name"].as_str().unwrap())
            .collect();
        assert_eq!(pnames, ["skill-core-pinned", "skill-my-synth", "memory-briefing", "save-lessons"]);

        let res = rpc(&c, json!({"jsonrpc":"2.0","id":2,"method":"resources/list"}));
        let uris: Vec<&str> = res["result"]["resources"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["uri"].as_str().unwrap())
            .collect();
        assert_eq!(
            uris,
            [
                "paperrock://skills/core-pinned",
                "paperrock://skills/my-synth",
                "paperrock://memory/briefing",
            ]
        );

        // Unadvertised imported skills remain loadable on demand via tools, prompts, and resources.
        assert!(tool_text_of(&c, "get_skill", json!({"name": "imported-07"})).contains("Follow steps."));
        let got_p = rpc(&c, json!({"jsonrpc":"2.0","id":3,"method":"prompts/get","params":{"name":"skill-imported-07"}}));
        assert!(got_p["result"]["messages"][0]["content"]["text"].as_str().unwrap().contains("Follow steps."));
        let got_r = rpc(&c, json!({"jsonrpc":"2.0","id":4,"method":"resources/read","params":{"uri":"paperrock://skills/imported-07"}}));
        assert!(got_r["result"]["contents"][0]["text"].as_str().unwrap().contains("Follow steps."));

        let _ = fs::remove_dir_all(vault.parent().unwrap());
    }

    #[test]
    fn hub_mcp_tools_search_fetch_subitems_and_attach_personal_taste_overlay() {
        let mut c = with_vault("hub-mcp", "auto", false);
        c.has_workspace = false;
        let vault = c.vault.clone().unwrap();

        let lib_dir = c.root.join("react-bits");
        fs::create_dir_all(lib_dir.join("src/components")).unwrap();
        fs::write(lib_dir.join("package.json"), r#"{"name":"react-bits","description":"Animated React UI components","keywords":["react","components"]}"#).unwrap();
        fs::write(lib_dir.join("README.md"), "# React Bits\n\nCopy-paste React components.\n\n```bash\nnpx jsrepo add react-bits\n```\n").unwrap();
        fs::write(lib_dir.join("src/components/Dock.tsx"), "export const Dock = () => null;").unwrap();
        fs::write(lib_dir.join("src/components/SpotlightCard.tsx"), "export const SpotlightCard = () => null;").unwrap();
        fs::write(lib_dir.join("src/components/SplitText.tsx"), "export const SplitText = () => null;").unwrap();

        let ingest = crate::hub::ingest_sources(&vault, &lib_dir.to_string_lossy(), "Design Studio");
        assert_eq!(ingest.imported.len(), 1);

        // Save one shareable taste rule and one local-only taste rule linked to `hub:react-bits`
        memory::remember(
            &vault,
            memory::Req {
                name: "Motion restraint".into(),
                description: "Keep animations subtle and respect reduced motion".into(),
                body: "Prefer 200ms ease-out transitions.".into(),
                mtype: "preference".into(),
                linked: vec!["hub:react-bits".into()],
                share: Some("any".into()),
                explicit: true,
                origin: "user".into(),
                ..Default::default()
            },
        )
        .unwrap();
        memory::remember(
            &vault,
            memory::Req {
                name: "Private secret rule".into(),
                description: "Local client note for react-bits".into(),
                body: "Internal experimental preference.".into(),
                mtype: "preference".into(),
                linked: vec!["hub:react-bits".into()],
                share: Some("local-only".into()),
                explicit: true,
                origin: "user".into(),
                ..Default::default()
            },
        )
        .unwrap();

        let tools = rpc(&c, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}));
        let tnames: Vec<&str> = tools["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert!(tnames.contains(&"hub_plan") && tnames.contains(&"hub_stacks") && tnames.contains(&"hub_search") && tnames.contains(&"hub_get"));

        let briefing = tool_text_of(&c, "memory_briefing", json!({}));
        assert!(briefing.contains("Engineering Hub stacks: Design Studio (1 resources, 3 items)"));

        let stacks_out = tool_text_of(&c, "hub_stacks", json!({}));
        assert!(stacks_out.contains("**Design Studio**: 1 resource(s), 3 indexed sub-item(s)"));

        let search_out = tool_text_of(&c, "hub_search", json!({"query": "spotlight", "stack": "Design Studio"}));
        assert!(search_out.contains("`react-bits` / `spotlightcard`"));

        let card = tool_text_of(&c, "hub_get", json!({"id": "react-bits"}));
        assert!(card.contains("Keep animations subtle"));
        assert!(!card.contains("Local client note for react-bits"), "cloud client must not see local-only taste notes");
        assert!(card.contains("Indexed sub-items (3)") && card.contains("spotlightcard"));

        let sub = tool_text_of(&c, "hub_get", json!({"id": "react-bits", "item": "spotlight"}));
        assert!(sub.contains("Keep animations subtle"));
        assert!(sub.contains("export const SpotlightCard"));

        // Stage 3: Workflow recipes + hub_plan smart router
        let b2w_dir = c.root.join("blender-to-web");
        fs::create_dir_all(b2w_dir.join("skills/b2w")).unwrap();
        fs::write(b2w_dir.join("README.md"), "# Blender to Web\n\nInteractive 3D web heroes.\n").unwrap();
        fs::write(b2w_dir.join("skills/b2w/SKILL.md"), "---\nname: b2w\ndescription: Three.js hero\n---\nSteps.\n").unwrap();
        let any_dir = c.root.join("anymachine");
        fs::create_dir_all(&any_dir).unwrap();
        fs::write(any_dir.join("README.md"), "# AnyMachine\n\nProcedural Blender machines.\n").unwrap();
        fs::write(any_dir.join("PIPELINE.md"), "# Pipeline\n\nMechanism checks.\n").unwrap();
        crate::hub::ingest_sources(&vault, &b2w_dir.to_string_lossy(), "3D & Blender");
        crate::hub::ingest_sources(&vault, &any_dir.to_string_lossy(), "3D & Blender");
        crate::hub::bootstrap_recipes(&vault).unwrap();

        memory::remember(
            &vault,
            memory::Req {
                name: "3D budget rule".into(),
                description: "Keep GLB assets under 2 MB".into(),
                body: "Decimate dense meshes.".into(),
                mtype: "preference".into(),
                linked: vec!["hub:blender-to-web".into()],
                share: Some("any".into()),
                explicit: true,
                origin: "user".into(),
                ..Default::default()
            },
        )
        .unwrap();
        memory::remember(
            &vault,
            memory::Req {
                name: "3D private note".into(),
                description: "Internal local blender key".into(),
                body: "Local only.".into(),
                mtype: "preference".into(),
                linked: vec!["hub:blender-to-web".into()],
                share: Some("local-only".into()),
                explicit: true,
                origin: "user".into(),
                ..Default::default()
            },
        )
        .unwrap();

        let planned = tool_text_of(&c, "hub_plan", json!({"task": "build a 3D interactive hero in Blender"}));
        assert!(planned.contains("3d-hero-pipeline"));
        assert!(planned.contains("blender-to-web") && planned.contains("anymachine"));
        assert!(!planned.contains("spotlightcard"));
        assert!(planned.contains("Keep GLB assets under 2 MB"));
        assert!(!planned.contains("Internal local blender key"));

        let recipe_card = tool_text_of(&c, "hub_get", json!({"id": "recipe:3d-hero-pipeline"}));
        assert!(recipe_card.contains("# Workflow Recipe: 3D Blender to Interactive Web Hero"));
        assert!(recipe_card.contains("Keep GLB assets under 2 MB"));

        assert!(parse_args(&["--vault".into(), "v".into(), "--hub-organize".into()]).unwrap().hub_organize);

        // Stage 4: Cross-system recipes (Hub + Vault skills/commands) & unified hub_plan
        library::save_vault_item_full(
            &vault,
            "commands",
            "a11y-audit",
            "Audit accessibility contrast and ARIA semantics",
            "Inspect page DOM for WCAG AA issues.",
            &[],
            "",
            &["design".into(), "3d".into()],
            "user",
            "",
            "",
            "UI & Design",
            false,
            None,
        )
        .unwrap();
        library::save_vault_item_full(
            &vault,
            "skills",
            "webgl-perf",
            "Keep Three.js interactive heroes at 60fps on mobile",
            "Cap pixel ratio at 2 and reuse geometries.",
            &[],
            "",
            &["3d".into(), "threejs".into()],
            "user",
            "",
            "",
            "UI & Design",
            false,
            None,
        )
        .unwrap();
        crate::hub::save_recipe(
            &vault,
            crate::hub::HubRecipe {
                slug: "full-3d-ship".into(),
                name: "Full 3D Ship Pipeline".into(),
                description: "Build a 3D Blender scene and run accessibility command verification.".into(),
                stack: "3D & Blender".into(),
                triggers: vec!["ship 3d".into()],
                steps: vec![
                    crate::hub::RecipeStep {
                        resource: "blender-to-web".into(),
                        role: "3D".into(),
                        instruction: "Export interactive GLB hero.".into(),
                        item: String::new(),
                    },
                    crate::hub::RecipeStep {
                        resource: "command:a11y-audit".into(),
                        role: "QA".into(),
                        instruction: "Verify accessible fallbacks and focus.".into(),
                        item: String::new(),
                    },
                ],
                pinned: false,
            },
        )
        .unwrap();

        let cross_plan = tool_text_of(&c, "hub_plan", json!({"task": "ship 3d hero with threejs"}));
        assert!(cross_plan.contains("`hub_get(\"blender-to-web\")`"));
        assert!(cross_plan.contains("`get_command(\"a11y-audit\")`"));
        assert!(cross_plan.contains("`get_skill(\"webgl-perf\")`"));
        assert!(cross_plan.contains("Keep GLB assets under 2 MB"));
        assert!(!cross_plan.contains("Internal local blender key"));

        let _ = fs::remove_dir_all(&c.root);
    }
}
