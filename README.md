<div align="center">

# paperRock

**One Git-backed, local-first AI memory vault & reusable skills bank — shared across every IDE and coding agent via MCP.**

[![CI](https://github.com/MacMbizo/paperRock/actions/workflows/ci.yml/badge.svg)](https://github.com/MacMbizo/paperRock/actions/workflows/ci.yml)
[![License: Private](https://img.shields.io/badge/License-Private%20%2F%20All%20Rights%20Reserved-B91C1C.svg)](LICENSE)
[![Built with Tauri 2](https://img.shields.io/badge/Tauri-2.x-24C8D8?logo=tauri&logoColor=white)](https://tauri.app/)
[![Rust 2024](https://img.shields.io/badge/Rust-2024%20Edition-000000?logo=rust&logoColor=white)](src-tauri/Cargo.toml)
[![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![MCP Compatible](https://img.shields.io/badge/Protocol-MCP-6E56CF)](src-tauri/src/mcp.rs)
[![Local-First](https://img.shields.io/badge/Storage-Local%20Markdown%20%2B%20Git-2EA043)](#vault-structure)

[Why paperRock?](#why-paperrock) · [Architecture](#architecture) · [Core Capabilities](#core-capabilities) · [Supported IDEs](#supported-ides--agents) · [MCP Tools](#mcp-tools--resources) · [Vault Structure](#vault-structure) · [Quick Start](#quick-start)

</div>

---

## Why paperRock?

Every coding assistant asks you to maintain separate instruction files (`CLAUDE.md`, `GEMINI.md`, `AGENTS.md`, `.cursor/rules/*`), and valuable architectural decisions, design principles, and hard-won lessons stay trapped in individual sessions or tools.

**paperRock** replaces fragmented per-project prompt files with one **central, plain-markdown vault and skills bank**:

- Capture decisions, preferences, corrections, project context, and lessons **once** — whether from you directly or over MCP from Claude Code, Antigravity, Gemini CLI, Cursor, Windsurf, VS Code, Trae AI, or Codex.
- Surface the right rules automatically at session start via **`memory_briefing`** (project-scoped and domain-focused) and semantic/keyword **`memory_recall`**.
- Synthesize recurring lessons into reusable **`SKILL.md` playbooks**, cross-link decisions to skills, detect contradictions across tools, and keep everything versioned locally in Git.

---

## Architecture

```mermaid
flowchart LR
  IDEs["IDEs and CLIs (Antigravity, Claude Code, Gemini CLI, Cursor, Windsurf, VS Code, Trae AI, Codex)"] -->|"stdio JSON-RPC (MCP)"| MCP["paperrock-mcp Binary"]
  App["paperRock Desktop App (Tauri 2 + React 19)"] -->|"Direct Read / Write + Git Snapshots"| Vault["Central Markdown Vault (paperRock-memory)"]
  MCP -->|"Briefings, Recall, Remember, Skills"| Vault
  Vault -.->|"Optional Toggle"| Notes["Local Markdown Notes Workspace"]
  Providers["AI Providers (Ollama Local, Gemini, Claude, OpenAI)"] -->|"Skill Synthesis & Embeddings"| App
```

- **`paperrock`** — Desktop hub for reviewing agent-proposed memories, browsing decisions & synthesized skills, previewing briefings, resolving contradictions, and connecting IDEs.
- **`paperrock-mcp`** — Lightweight Rust stdio MCP server spawned on demand by any MCP-compatible IDE or CLI (`--vault <dir>`, optional `--trust local`, optional workspace notes).

---

## Core Capabilities

### Central Memory Vault & Privacy Controls
- **Typed Memory Capture**: Organizes knowledge into `decision`, `preference`, `feedback`, `lesson`, `project`, `profile`, `growth`, and `reference`.
- **Approval Modes**: Run in **Review all** (inbox queue), **Balanced** (auto-save lessons, queue others), or **Auto** (direct commit with full undo via `_trash/` and Git).
- **Strict Trust Boundaries**: Per-memory `share` tiers (`any`, `local-only`, `never`) ensure personal notes never leave your machine to cloud clients, backed by an automatic secret/credential guard.
- **Real-Time Contextual Cues & Nudges**: Ambient `trigger` and `file_globs` hooks (`UserPromptSubmit` / `PreToolUse` in Claude Code) plus `semantic_memory` meaning-based search powered by local Ollama embeddings.

### Vault Skills & Agents Bank
- **AI Skill Synthesis**: Clusters related decisions, preferences, and lessons via Ollama, Gemini, Claude, or OpenAI into new or updated `SKILL.md` playbooks with bi-directional memory ↔ skill links.
- **Dedicated `skills/synthesized/` Folder & Growth Monitor**: Tracks synthesized skills separately from external repo imports with `created` dates, content-driven `revision` counters (`v1`, `v2+`), grounded link totals, and automatic MCP availability right behind Pinned (`★`) skills.
- **Built-In + Primary Auto-Exposure, Rest On Demand**: Over MCP, `paperrock-mcp` automatically advertises built-in memory workflows (`memory-briefing`, `save-lessons`) alongside your **Pinned (`★`)** and **Synthesized (`✦`)** skills, while imported/other skills, agents and slash commands stay on demand via `list_library` + `get_skill` / `get_agent` / `get_command` (keeping 500+ imported items out of context until needed). Import scans a Git repo or folder for `SKILL.md` packages, agent files in `agents/` folders and command files in `commands/` folders.
- **Git Repo & Local Folder Importer**: Batch-scan repositories or local directories for `SKILL.md`, `AGENT.md`, and `_schema.yaml` collections, run an automatic safety scan for secrets/prompt-injection/remote pipe risks, track upstream commit SHAs, and check for updates.
- **Structured Management at Scale**: Automatic classification into 10 domain categories (`UI & Design`, `AI & Agents`, `Backend & APIs`, `Architecture & Review`, `Testing & QA`, `Security & Compliance`, `DevOps & Cloud`, `Data & Research`, `Product & Marketing`, `General`), pinning (`★`), slug rename with automatic memory link rewriting, and bulk operations.

### Unified Toolbox (Skills, Agents, Commands, Toolkits & Recipes)
- **Zero-Friction Smart Ingest (`hub_smart_ingest`)**: Drop any GitHub URL, video link list, or local folder into **+ Add repos / links / folder**. paperRock automatically inspects each source: standalone `SKILL.md` / `AGENT.md` / `/command` packs are safety-scanned and auto-sorted per item into their matching domain stacks (`UI & Design`, `Data & Research`, `Security & Compliance`, `Backend & APIs`, etc.), while multi-file component libraries, `DESIGN.md` specs, and CLI/3D/motion repos are cached as Toolkits.
- **One Shared Taxonomy & Two Clarity Tiers**: The unified **Toolbox** tab organizes Playbooks (`skills/`, `agents/`, `commands/`), external Toolkits (`hub/` + `_cache/repos/`), and cross-system Workflow Recipes (`hub/_recipes.yaml`) under the same domain stacks. Connected AIs see only **Active upfront (`★` / `✦`)** items at session start while routing across everything on demand via **`hub_plan(task)`**, **`list_library`**, and **`hub_get`**.
- **AI Organize, Stack Locks & 1-Click Promote**: Lock any custom stack (`stack_locked`), let AI Organize & Recipes group unlocked repos into any new domain and draft cross-system pipelines, or promote any cached Hub markdown sub-item straight into your editable Skills bank.

### Multi-IDE Continuity & Governance
- **Universal Multi-IDE MCP Setup Hub**: Inspects and configures 8 clients in one click with one-time `.paperrock-backup` safety backups and atomic writes.
- **Domain-Aware Briefings & Live Previewer**: Focus `memory_briefing(project, domain)` on specific areas (e.g., `mobile, pwa`, `security`) and inspect the exact markdown + token estimate before any agent sees it.
- **Cross-Agent Activity Timeline**: Filterable unified feed showing which assistant (`Claude Code`, `Antigravity`, `Gemini CLI`, `Cursor`, `Synthesized`, `You`) contributed which decision, skill, or vault snapshot.
- **Contradiction Guard & 1-Click Supersede**: Detects opposing guidance (`X over Y` vs `Y over X`, `always` vs `never` on overlapping scopes), warns agents via MCP on save, and resolves conflicts side-by-side by merging linked skills and archiving the superseded note to `_trash/`.

### Optional Notes Workspace & Themes
- **Vault-First Mode**: Keep **Notes** toggled off for a focused Memory & Skills workspace, or enable it for a local markdown editor (TipTap, `[[wikilinks]]`, link graph, typed folders, daily notes, `.docx` import/export, and AI Ask Notes).
- **5 Built-in Visual Themes**: Switchable themes tailored for calm reading as well as developer-focused workflows.

---

## Supported IDEs & Agents

Manage registrations from **Settings → Agent memory → Connected IDEs & Agents**:

| Client | Transport / Schema | Default Config Path | Management |
| --- | --- | --- | --- |
| **Antigravity** | JSON (`mcpServers`) | `~/.gemini/antigravity/mcp_config.json` | 1-click Connect / Update / Disconnect |
| **Gemini CLI** | JSON (`mcpServers`) | `~/.gemini/settings.json` | 1-click Connect / Update / Disconnect |
| **Cursor** | JSON (`mcpServers`) | `~/.cursor/mcp.json` | 1-click Connect / Update / Disconnect |
| **Windsurf** | JSON (`mcpServers`) | `~/.codeium/windsurf/mcp_config.json` | 1-click Connect / Update / Disconnect |
| **VS Code** | JSON (`servers`, `type: stdio`) | `%APPDATA%/Code/User/mcp.json` *(Win)* / OS User config | 1-click Connect / Update / Disconnect |
| **Trae AI** | JSON (`mcpServers`) | `%APPDATA%/Trae/User/mcp.json` *(Win)* / OS User config | 1-click Connect / Update / Disconnect |
| **OpenAI Codex CLI** | TOML guarded block | `~/.codex/config.toml` | 1-click Connect / Update / Disconnect |
| **Claude Code** | CLI + Hooks + `CLAUDE.md` | `~/.claude.json` & `~/.claude/settings.json` | Guided CLI + Hook Installer |

---

## MCP Tools & Resources

Implemented in [`src-tauri/src/mcp.rs`](src-tauri/src/mcp.rs):

| Tool | Purpose |
| --- | --- |
| `memory_briefing` | Session-start summary of memories, ambient cues, and top (`★` / `✦`) skills; accepts `project` and `domain`. |
| `memory_recall` | Keyword + local-Ollama semantic search across vault memories, plus recommended linked skills. |
| `memory_remember` | Record a decision, preference, lesson, or project note with automatic client origin stamping and contradiction checks. |
| `memory_confirm` | Mark a memory as still accurate to reset staleness checks. |
| `memory_forget` | Move an outdated memory to `_trash/` (recoverable). |
| `list_library` | Filter available vault & workspace skills/agents by `kind`, `query`, or `category` (including `synthesized`). |
| `get_skill` / `get_agent` | Load full `SKILL.md` / `AGENT.md` instructions, optionally bound to a `task`. |
| `hub_plan` / `hub_stacks` / `hub_search` / `hub_get` | Unified router across Hub toolkits and Vault skills/agents/commands via multi-step Workflow Recipes (`hub_plan`), stack browsing, sub-item search, and surgical fetch + personal taste notes. |
| `list_notes` / `read_note` / `search_notes` / `get_links` / `write_note` | Exposed only when launched with a notes workspace path (and `--allow-write` for `write_note`). |

Also exposes MCP **Prompts** (`memory-briefing`, `save-lessons`, `skill-<name>`, `agent-<name>`) and **Resources** (`paperrock://memory/briefing`, `paperrock://skills/<name>`, `paperrock://agents/<name>`).

---

## Vault Structure

Everything lives as human-readable markdown with YAML frontmatter inside your chosen vault folder (e.g., `~/paperRock-memory`):

```text
paperRock-memory/
├── _vault.yaml                 # Vault mode and review cadence
├── INDEX.md                    # Generated memory directory
├── decision/                   # Architectural & design choices
├── preference/                 # Coding, tooling, and workflow preferences
├── lesson/                     # Trigger-indexed lessons learned
├── feedback/                   # Corrections recorded from reviews
├── project/                    # Project-specific context
├── profile/                    # Local-only personal notes (withheld from cloud MCP clients)
├── growth/                     # Coaching focus & reflection entries
├── skills/
│   ├── synthesized/<slug>/     # Playbooks synthesized from captured memories (with revision history)
│   └── <slug>/SKILL.md         # Imported or custom skills
├── agents/                     # Custom agent persona definitions
├── hub/                        # Engineering Hub repo manifests, catalogs & _recipes.yaml workflows
├── _inbox/                     # Pending agent observations awaiting approval
└── _trash/                     # Recoverable forgotten memories & deleted skills
```

---

## Quick Start

### Prerequisites
- **Node.js** `22+` and `npm`
- **Rust** `1.90+` (`2024` edition) & Tauri v2 system prerequisites
- **Git** CLI (for automatic vault history snapshots and repo skill imports)

### Run in Development

```bash
git clone https://github.com/MacMbizo/paperRock.git
cd paperRock
npm install
npm run tauri dev
```

### Run Verification Suite

```bash
# Rust unit tests (154 tests across memory, library, hub, mcp, ide_setup, skills_engine, git)
cargo test --manifest-path src-tauri/Cargo.toml --lib

# TypeScript, frontend Vitest suite, and Oxlint
npx tsc -b
npm test
npm run lint
```

### Build Desktop & MCP Release Binaries

```bash
npm run package
```

> Use `--vault <path>` when launching `paperrock-mcp` standalone, and add `--trust local` only for local models (e.g., Ollama) allowed to see `local-only` memories.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

Copyright © 2026 MacMbizo. All rights reserved. See [LICENSE](LICENSE) for details.
