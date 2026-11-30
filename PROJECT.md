# paperRock — Project Brief & Handoff

> Full context for continuing work from `C:\Prj\paperRock`. Read this first. It records the user's goals, every decision made, the approved plan, what is built, the environment gotchas hit so far, and what to do next.

---

## RESUME HERE (last updated 2026-11-11)

> Sections 5 and 8 below are the original MVP-era notes and are **historical**. The truth is this block, §10 (Milestone 7: shared agent memory) and §11 (launch plan). Read those first.

### Session 2026-11-30 (later): a11y fixes, rescan statuses, bulk undo (NOT verified by the user in the app)
- `/a11y-audit` (library command; scanner scripts reviewed first: stdlib, read-only) run on `src/`: fixed label associations (AiSettings, SemanticSettings), AiPanel model select name, keyboard-operable Collection table (title + sortable headers are buttons, `aria-sort`), MemoryPanel heading levels. Report: `a11y-report.md`. ~80% of the scanner's raw findings were false positives on React components (per-file landmark checks, implicit `<label>` wrapping).
- **Rescan only highlights new entities:** imports now store `source_hash` (FNV of normalised description+body, `library::fingerprint`) in the item's frontmatter; `write_vault_item_ext` preserves it on later edits. `skills_engine::import_status` classifies each scanned entry: new / duplicate (same body under another name, in the library or earlier in the scan) / up-to-date / update (changed upstream, your copy untouched) / edited (you changed it, upstream didn't) / conflict (both) / changed (legacy import, cause unknown) / clash (name belongs to another source or to your own entry). UI (`lib/importStatus.ts`): view chips (Needs attention default, New, Changed, Already in library, Duplicates, All); only clean new + safe updates pre-ticked. Live dry run on the real vault vs `C:\Prj\agent-skills`: 964 entries, 948 up-to-date, 16 new (`live_rescan` ignored test).
- **Inbox batch decisions:** checkboxes on inbox cards + "Select all / Approve selected / Reject selected" bar (shown with 2+ proposals); confirm only when some proposals replace saved memories; toast Undo reverses the whole batch. Rust `memory::bulk(action: approve|reject|unapprove|unreject)` runs the same rules as the single actions (share can't loosen, replaced version kept) with one index rebuild and ONE git snapshot; Tauri `memory_bulk`. Deliberately not an MCP tool (only the person approves).
- **Bulk CRUD:** bulk delete now returns what moved to `_trash/` and the toast offers Undo (`library::restore_vault_items`, Tauri `vault_skills_restore`; paths validated, never overwrites). Bulk bar gained "Select all from source…" (removes a whole import in two clicks).

### Session 2026-11-30: agents + slash commands in the library, better library search (NOT verified by the user in the app)
- Import scanner (`skills_engine::discover_in_dir`) now also finds Claude Code style **flat agents** (`.md` with frontmatter below any `agents/` folder) and **slash commands** (`.md` below any `commands/` folder; `argument-hint`, `allowed-tools`). Skips README/CLAUDE/TEMPLATE etc., files without frontmatter, and docs-site mirrors (`title` without `name`). Dry run on `C:\Prj\agent-skills`: 694 skills, 121 agents, 149 commands (before: 0 agents, 0 commands). Rerun: `PAPERROCK_SCAN_DIR=C:/Prj/agent-skills cargo test --lib live_scan_dir -- --ignored --nocapture`.
- New library kind `commands` (vault `commands/<name>.md`, `Item.argument_hint`, `library::KINDS/is_kind/singular`, memory links `command:<name>`). MCP: `get_command(name, arguments)` fills `$ARGUMENTS`; `list_library` takes `kind: commands`.
- `list_library` search is now word-based and ranked (`library::search`): each word matched separately with loose endings, name > tags > category > description, full matches first then partial; "excel" no longer matches "excellence"; an unknown category lists the real ones; a getter miss names the right kind or the closest names. In-app search also matches words separately.
- UI: Commands tab, "+ New command", tools/model/argument-hint fields, import panel labels. Hooks in those repos (scripts + hooks.json) are deliberately NOT imported (executable code; needs the Skill Checker idea in §11.8 first).

### Latest session (2026-11-11): design review fixes + Claude Code mod (NOT verified by the user)
- Commits: `30570c4` checkpoint (all M7 work, `ui-ux-pro-max-skill/` now git-ignored), `dc8d2b1` design-review fixes.
- Design review (design-superpowers:design-review) fixed: white-on-accent contrast left in the watch-out tag and setup badges (new `--on-warn` token); sidebar tree rows and note tabs keyboard-operable, hover-only row actions also show on focus (`.row-actions`); emoji controls (✨ ⧉ × ✕) replaced by SVG icons (`icons.tsx`: x, trash, wand, split, check, chevrons, dot; IconButton now 32px, accepts className/size/danger); Memory panel: Approve/Reject on the collapsed row, undo toast, description-first titles, scope picker (`splitScope`/`joinScope`), date input for expiry, Review/Library tab groups; `useDialog` (focus trap, Escape, restore focus, aria-modal) on the Memory and Settings dialogs; `friendlyError()` (`src/lib/errors.ts`) everywhere a raw `String(e)` was shown; `--danger-bg`/`.error-box` replace hard-coded red.
- Rust: `memory::unapprove` (restores the replaced version from `_trash/replaced-<slug>.md`) and `memory::unreject`; Tauri `memory_unapprove/unreject`; `paperrock-mcp --vault <v> --inbox | --approve <id> | --reject <id> | --undo-approve <id> | --undo-reject <id> | --mark-reviewed` (JSON out; deliberately NOT MCP tools: only the person approves).
- **Claude Code mod `paperrock-inbox`** at `C:\Users\Mac\.claude\dev-mods\3518e65f-53e9-460c-a063-a21b4e7b6ba0\paperrock-inbox\` (session dev-mods folder; copy it somewhere permanent before sharing): card under each `memory_remember` call with Approve/Reject/Undo, band above the prompt while proposals/watch-outs wait, `/inbox` pane, status-line count; finds exe + vault from `~/.claude.json`; denies Bash/PowerShell calls running the review flags and Write/Edit into the vault. `claude plugin validate` passes, `claude plugin test` 2/2. The user plans to make a repo for it (name of the app not final).
- Rebuild gotcha: running Claude Code sessions keep `target-pkg/release/paperrock-mcp.exe` open as their MCP server. Don't kill them: rename the exe aside (`paperrock-mcp.exe.old-<stamp>`, Windows allows renaming a running exe) and build; delete the `.old-*` files once those sessions have restarted.

### Where things stand
- **All six planned milestones and the added Milestone 7 (agent memory) are built.** Stack: Tauri 2 + React 19 + TypeScript + Tiptap + Tailwind 4 + zustand; Rust backend; MCP server as a separate binary (`paperrock-mcp.exe`).
- **Tests (all passing at last run):** Rust `cargo test --lib` = 107 passed + 3 `#[ignore]` live tests (need a running Ollama); frontend `npm test` = 122 passed (17 files); `npx tsc -b` clean; `npx oxlint` shows only two old harmless `set-state-in-effect` warnings (HistoryPanel.tsx:33, Collection.tsx:52).
- **Verified by the user (said so in conversation):** the app opens and runs; M1-M4; M5 slices 1-2 (sync to ~/.claude, MCP library); the whole of M7 as it was built: vault + MCP tools + write modes, Inbox + "what changed" digest, Claude Code session-start hook (a fresh session recalled saved memories and this project's details), projects + lessons + `save-lessons`, Health tab, other-platform exports, the redesigned Settings (left nav + checklist), and the one-click "Fix it for me" Claude Code registration ("just perfect"). The user also said the new look is better.
- **Known weak spot:** the Growth analysis said "not enough" on the user's real vault. Cause is data, not a bug: 11 mostly-preference notes, so the model restates single notes and the >= 2-notes rule rejects them (see §10). Improves once real lessons exist (the CLAUDE.md block now asks Claude to offer `save-lessons` after long sessions; user must reinstall that block in Settings to get it).
- **Never explicitly confirmed by the user:** the NSIS **installer** (`npm run package`) has been built but never run; M5 slice 3 (meaning search in Ctrl+K, import/export docx/html) and M6 (themes, tabs, split view, in-app dialogs) were reported working only in the sense that the app ran; nothing was reported broken.

### Build state (important)
- Latest exe: `C:\Prj\paperRock\src-tauri\target-pkg\release\paperrock.exe`, rebuilt 2026-11-11 with the sidebar header fix and the design-review fixes (see "Latest session").
- To rebuild: the user must **close paperRock first** (a running exe locks the file; never kill their window). Then from `C:\Prj\paperRock` in Git Bash: `export PATH="$PATH:$HOME/.cargo/bin" CARGO_TARGET_DIR="C:/Prj/paperRock/src-tauri/target-pkg"; node scripts/prepare-mcp.mjs; npx tauri build --no-bundle`. Check first with PowerShell `Get-CimInstance Win32_Process | ? Name -eq 'paperrock.exe'`. An exe launched by Claude from its own shell can hold the WebView2 profile and make the user's launch flash and close: never launch the app unless asked, and close it after.
- Installer: `npm run package` (NSIS; MCP server bundled as a sidecar). NSIS 3.13 + `nsis_tauri_utils.dll` are cached in `%LOCALAPPDATA%\tauri\NSIS` (hash-verified) because the user's router DNS intermittently fails for GitHub hosts. Not yet run by the user.
- The user's Claude Code registration of the memory server is now **user-scope** and points at the `target-pkg` exe (created by the in-app "Fix it for me"). A different exe path later => Settings shows "Reconnect Claude Code" => one click fixes it. The session-start hook in `~/.claude/settings.json` also points at that exe (backups: `settings.json.paperrock-backup`, `CLAUDE.md.paperrock-backup`).
- The memory vault is `C:\Users\Mac\paperRock-memory` (own git repo; settings in `_vault.yaml`; `_stats.json`/`_embeddings.json` are git-ignored caches). App config lives in `%APPDATA%\com.paperrock.app` (`ai-settings.json`, `memory-settings.json`, `claude-sync.json`). Ollama models on the user's machine: llama3.2 (the AI-settings model), a Qwen2.5-Coder 14B GGUF (good for the growth analysis), qwen3-coder:30b (runs out of GPU memory), nomic-embed-text and mxbai-embed-large (embeddings).

### Gotchas worth remembering (new since §6)
- **Never write files with Python/bash heredocs when the text has backslashes or both quote types**: escapes get mangled and shells give "unexpected EOF". Use the Write tool to create a script file (raw strings) and run it, or use the Edit tool.
- **DNS is flaky on the user's network** (GitHub hosts, uupm.cc, skillsaggregator.com). The WebFetch tool fails with ENOTFOUND; `curl` with retries usually gets through.
- **Claude Code stores `claude mcp add` registrations per project** (local scope) in `~/.claude.json`; re-adding after the exe path changes fails with "already exists". The app now handles this (`claude_setup::mcp_fix_plan` / `run_mcp_plan`).
- Tailwind 4 resets button cursors: a global pointer-cursor rule lives in `src/index.css`. Use the tokens `--on-accent`, `--danger`, `--warn` and class `text-on-accent` (contrast-checked) instead of `text-white` / hard-coded reds.
- `vite.config.ts` scopes vitest to `src/**/*.test.*`; `.oxlintrc.json` ignores `ui-ux-pro-max-skill/`, `dist/`, `src-tauri/`.
- A third-party clone `ui-ux-pro-max-skill/` (github nextlevelbuilder/ui-ux-pro-max-skill, MIT) sits in the project root **on purpose: the user put it there so Claude can use it for design work.** It was audited (Python scripts: no network/subprocess/file-write/eval; its CLI only copies a skill folder) and is used **without installing**: `python ui-ux-pro-max-skill/.claude/skills/ui-ux-pro-max/scripts/search.py "<query>" --design-system -p paperRock` (also `--domain ux|style|color|typography|landing`). Never pass `--persist`/`--force` without asking. Installing it globally (copying `.claude/skills/ui-ux-pro-max` to `~/.claude/skills`) was offered but not requested yet. Don't commit that folder to paperRock's repo (it has its own .git).
- The user's own stored preference (in the memory vault): do not install or run unknown third-party tools automatically; show where something comes from and what it can do first.

### Pending decisions for the user
1. Whether to install the design skill globally (reversible: delete the folder).
2. Launch decisions in §11: licence (recommended MIT), final name "paperRock" (needs trademark/availability check), who/what GitHub account publishes and whether the user's name appears, lead audience (recommended: heavy Claude Code/Cursor users tired of repeating themselves).
3. Whether to build the Skill Checker + provenance feature (§11.7). The user said it is a *separate conversation* from the launch work.

### Suggested next steps (in the order I would do them)
1. Rebuild the exe with the sidebar fix (needs the app closed) and let the user confirm the header reads "paperRock"/the workspace name.
2. **Run the installer once** (`npm run package`) and check the installed copy: the ⚙ Agent memory checklist should find the bundled `paperrock-mcp.exe`; "Fix it for me" repoints Claude Code to it.
3. Launch work (§11): draft `site/` (static, GitHub Pages) + rewrite `README.md` with the copy in §11.4; capture a 60-second demo and screenshots together with the user; repo cleanup (remove personal paths, add LICENSE, `.github/workflows` release build, SHA256 checksums, exclude `ui-ux-pro-max-skill/`).
4. Finish the design pass: remaining emoji used as controls (the ✨ button text in AiPanel, ⧉ and × in TabBar), 44px touch targets, layouts below ~768px, font choice, a first-run walkthrough that reuses the memory checklist.
5. Revisit the Growth analysis rule only after the vault has real lessons (idea: allow single-note *strengths*).
6. Ideas not built: contradiction detection (needs a model), merge-duplicates action, per-client MCP access scopes, macOS/Linux builds in CI, code signing (SignPath Foundation is free for open source), per-project skill sync into a project's `.claude/`.

### Quick commands
- Typecheck `npx tsc -b`; tests `npm test`; Rust tests `cd src-tauri; cargo test --lib` (add `$env:Path += ";$env:USERPROFILE\.cargo\bin"` in a fresh PowerShell); lint `npx oxlint`.
- Live checks against real Ollama (read-only on the vault): `cargo test --lib live_ollama -- --ignored --nocapture`, `cargo test --lib live_embeddings -- --ignored --nocapture`, `PAPERROCK_VAULT=C:/Users/Mac/paperRock-memory PAPERROCK_OLLAMA_MODEL="hf.co/apto-as/Qwen2.5-Coder-14B-Instruct-Q5_K_M-GGUF:Q5_K_M" cargo test --lib live_vault -- --ignored --nocapture`.
- Dev run (rarely used now): `npm run tauri dev` (port 1420; close the window with its X, not the terminal).

---

## 1. What we are building

A **local, single-user desktop app for managing markdown files, mainly for projects.**

User's original requirements (verbatim intent):
1. Looks and feels like Notion, or better.
2. Edits like Word (WYSIWYG) but the output is markdown.
3. Works as a database for agents, skills, etc. (typed collections of markdown files).
4. Can summarise and categorise markdown.
5. "Brainstorm what else it should be able to do" (see §3).

## 2. Decisions already made (do not re-litigate)

| Topic | Decision |
|---|---|
| Platform | **Tauri 2** (Rust backend, web frontend) |
| AI provider | **Both**: Claude API and local models (Ollama) |
| Source of truth | **Plain `.md` files on disk**. SQLite index (later) is a rebuildable cache only |
| Scale | A few hundred notes |
| Users | Single user, no collaboration |
| Project location | `C:\Prj\paperRock` |

## 3. Feature brainstorm (backlog beyond the 4 core asks)

**Core workflow**
- Files stay the source of truth; app opens a folder; works with git, Obsidian, VS Code.
- Views over the same files: table, kanban, calendar, gallery, graph; filters and sorts.
- Wiki links `[[page]]`, backlinks panel, graph view, broken-link detection.
- Full-text search plus semantic search (local embeddings).
- Templates: project README, ADR, meeting note, agent spec, skill spec.
- Version history (git-backed diff/restore).
- Import/export: Notion export, Word `.docx`, PDF, HTML, web clipping to markdown.

**Project management**
- Project-scoped workspaces with status/owner/dates in frontmatter.
- Task checkboxes rolled up across files into a "my tasks" view.
- Decision log, changelog, weekly-summary auto-generation.

**Agent and skill library** (the distinctive part)
- Typed schemas for `SKILL.md`, agent definitions, prompts, MCP configs, CLAUDE.md with validation of required fields.
- One-click export/sync to `~/.claude/agents` and `~/.claude/skills`.
- Version, diff and tag skills; track which projects use which skill.
- Prompt playground to test a prompt/skill against a model.
- An **MCP server** exposing the workspace (search/read/write) to agents.
- Duplicate/overlap detection between skills.

**AI features**
- Auto-summary, auto-tagging, suggested category/folder, title cleanup.
- Ask-your-notes chat with citations.
- Batch "organise this folder" with a **preview-and-approve diff**; nothing changes silently.
- Writing assists (rewrite, expand, outline, extract action items).
- Local-model option (Ollama) for privacy; cloud option (Claude).

**Quality of life**
- Offline-first; optional sync via git or synced folder.
- Dark mode, themes, keyboard-first, tabs and split panes.
- Mermaid diagrams, code highlighting, math, images.
- Optional read-only static-site publish.

## 4. Approved plan

### Stack
- Tauri 2 + Rust backend; frontend Vite + React + TypeScript.
- Editor: Tiptap (ProseMirror) + `tiptap-markdown` for markdown round trip; slash menu, drag handles, tables, task lists, code blocks, Mermaid node (later).
- UI: Tailwind CSS 4 + Radix primitives (planned); `cmdk` palette; Zustand state.
- Rust crates planned: `notify` (watcher), `rusqlite` (FTS5), `serde_yaml` (frontmatter), `gix`/`git2` (history), `reqwest` (AI), `keyring` (API key).
- AI: provider trait with two impls (Anthropic Messages API, Ollama). **API key stays on the Rust side only.** Use model IDs from the claude-api skill (e.g. `claude-sonnet-5-5`, `claude-haiku-5-5`); load that skill before writing the AI code.

### Architecture
- **Workspace** = an opened folder. **Collections** = subfolders with a `_schema.yaml` (fields, types, view defaults). **Notes** = `.md` with YAML frontmatter (`type`, `title`, `tags`, `category`, `summary`, `status`, custom fields).
- **Rust IPC commands:** `open_workspace`, `list_tree`, `read_note`, `write_note` (atomic), `create/rename/move/delete`, `search`, `query_collection`, `backlinks`, `ai_summarize`, `ai_categorize`, `git_log/diff/restore`.
- **Index:** SQLite built on open, updated by the file watcher; tables for notes, frontmatter props, links, FTS5. Deletable at any time.
- **Writes:** external edits detected via watcher and reloaded; own writes suppressed to avoid loops. Preserve unknown frontmatter keys and key order.
- **AI flow:** produce a *proposal* (summary, tags, category) shown as a diff; apply only on approval. Batch mode queues files with progress.
- Capabilities (`src-tauri/capabilities/*.json`): scope fs access to the opened workspace only (currently all file access goes through our own commands, which reject paths escaping the workspace root).

### Milestones
1. **Scaffold + MVP** — *code written, see §5; not yet verified end to end.*
2. **Databases** — collection schemas, table + kanban views with filter/sort, templates (project README, ADR, meeting, agent, skill, prompt), schema validation for `SKILL.md`/agent files.
3. **AI** — provider settings (Claude key via keyring, Ollama URL), summarise/tag/categorise with approve-diff, batch organise.
4. **Linking + history** — `[[wiki links]]`, backlinks, graph view, git-backed history/restore.
5. **Agent integration** — sync/export skills and agents to `~/.claude`, MCP server over the workspace, semantic search with embeddings, import/export (docx/PDF/HTML).
6. **Polish** — themes/dark mode refinement, tabs/split panes, installer build.

### Verification checklist (end to end)
- `npm run tauri dev` launches; open a folder of ~300 generated `.md` files; tree loads in under 1 s.
- Round trip: edit in WYSIWYG, diff the file on disk (no unrelated changes, frontmatter preserved).
- Edit a file externally: app reloads it. Search returns hits; deleting the index and reopening rebuilds it.
- Collection views reflect frontmatter edits written back to the files.
- AI: mock-provider test for proposal/approve flow; manual run against Claude and Ollama.
- Rust unit tests (frontmatter, index), Vitest for editor serialisation; `npm run tauri build` produces an installer.

## 5. Current state (what exists now)

Milestone 1 code is written. **Rust backend compiles (`cargo check` and `tauri dev` build succeed). Frontend typechecks and `vite build` succeeds.** The app **has not been verified end to end by the user** (see §7).

### Files
```
C:\Prj\paperRock
  PROJECT.md, CLAUDE.md          this brief
  package.json                   scripts: dev, build, tauri
  vite.config.ts                 react + @tailwindcss/vite, port 1420 strict, watcher ignores src-tauri
  index.html, tsconfig*.json, .oxlintrc.json, .gitignore, README.md (Vite template)
  src/
    main.tsx                     entry
    App.tsx                      layout: Sidebar | (welcome | empty | Properties + Editor) + CommandPalette
    index.css                    Tailwind import, CSS variables (light/dark via prefers-color-scheme), editor typography
    store.ts                     Zustand: workspace, tree, current note, frontmatter data, body, loadId, debounced autosave (600 ms), flushes pending save before switching notes
    lib/ipc.ts                   typed wrappers over Tauri invoke + folder picker (plugin-dialog)
    lib/frontmatter.ts           splitFrontmatter / joinFrontmatter using `yaml` (preserves unknown keys; malformed YAML keeps whole file as body)
    components/Sidebar.tsx       tree, new note/folder, delete, folder "+" button
    components/Editor.tsx        Tiptap: StarterKit, Placeholder, TaskList/TaskItem, TableKit, Markdown (tiptap-markdown); resets content on loadId change
    components/Properties.tsx    frontmatter editor: scalars, string-array tags (comma separated), add/remove property
    components/CommandPalette.tsx  Ctrl+K, cmdk, calls `search`
  src-tauri/
    Cargo.toml                   package `paperrock`, lib name `app_lib`; deps: tauri 2, tauri-plugin-dialog, serde, serde_json
    tauri.conf.json              identifier `com.paperrock.app`, devUrl http://localhost:1420, window 800x600 centered + maximized
    capabilities/default.json    core:default, dialog:default
    src/lib.rs                   Workspace state + commands: open_workspace, list_tree, read_note, write_note (atomic temp+rename), create_note, create_folder, delete_entry, rename_entry, search (simple scan, max 50 hits)
    src/main.rs                  calls app_lib::run()
```
npm deps installed: @tauri-apps/api, plugin-dialog, @tauri-apps/cli, tiptap v3 (react, pm, starter-kit, task-list, task-item, table, placeholder, link), tiptap-markdown 0.9.0, cmdk, zustand, yaml, tailwindcss + @tailwindcss/vite.

### Known gaps in MVP code
- Search is a naive case-insensitive scan (no SQLite/FTS yet, no watcher).
- No file watcher: external edits are not picked up until a note is reopened.
- `rename_entry` exists in Rust and ipc.ts but has no UI.
- Slash menu, drag handles, Mermaid, wiki links: not implemented.
- Radix UI not yet used (plain Tailwind).
- Delete uses `confirm()`/`prompt()` browser dialogs (replace with proper UI later).
- No tests yet (Rust or Vitest).

## 6. Environment & how to run

- OS: Windows 11, shells: PowerShell 5.1 (primary) and Git Bash. Node 24.19, npm 11.17.
- **Installed this session:** Rust 1.99.1 stable MSVC via `winget install Rustlang.Rustup`; VS 2022 Build Tools (C++ workload) installed by the user (needed UAC approval, which failed from a background run).
- `cargo` is at `C:\Users\Mac\.cargo\bin`. A terminal opened before the Rust install won't have it: `$env:Path += ";$env:USERPROFILE\.cargo\bin"`.
- Run the app (from `C:\Prj\paperRock`): `npm run tauri dev`. First build compiles ~350 crates (several minutes); later builds take seconds.
- Typecheck frontend: `npx tsc -b`. Build frontend: `npx vite build`. Rust check: `cd src-tauri; cargo check`.
- Opening http://localhost:1420 in a normal browser **cannot work**: Tauri commands (`invoke`) exist only inside the native paperRock window. That produced `TypeError: Cannot read properties of undefined (reading 'invoke')`.

### Gotchas learned (important)
1. **Port 5173** was occupied by a Vite server from another project (`C:\Prj\newdoc`). paperRock therefore uses **port 1420**. Never kill other projects' processes; check the owner with `Get-NetTCPConnection` + `Win32_Process` first.
2. **PowerShell 5.1 `Set-Content -Encoding utf8` writes a BOM**, which broke `tauri.conf.json` ("expected value at line 1 column 1"). Write JSON/config with `[IO.File]::WriteAllText(path, text, (New-Object System.Text.UTF8Encoding($false)))` or the Edit/Write tools.
3. Vite's watcher spammed EBUSY errors from `src-tauri/target`; fixed with `server.watch.ignored: ['**/src-tauri/**']`.
4. Default identifier `com.tauri.dev` was replaced with `com.paperrock.app` so the WebView2 data folder (`%LOCALAPPDATA%\com.paperrock.app`) is unique.
5. winget installs requiring elevation fail (exit 1602) when run from a background process; have the user run them with the `!` prefix.
6. Claude Code reaps background shells under memory pressure. Don't restart them unprompted; leftover `msedgewebview2.exe` children and a dev build are memory-heavy.
7. Waiting on build output with `grep` fails because of ANSI colour codes; strip with `sed 's/\x1b\[[0-9;]*m//g'` first. Foreground `Start-Sleep` is blocked; use a background `until` loop.

## 7. RESOLVED: the window did not show (root cause below)

**Resolved 2026-11-07.** Cause: orphaned `msedgewebview2.exe`/`paperrock.exe` processes from earlier runs held the WebView2 profile (`%LOCALAPPDATA%\com.paperrock.app\EBWebView`), so the next launch panicked with `WebView2 error 0x800700AA (resource in use)` before any window existed; a stale Vite on port 1420 also blocked `tauri dev`. Fix: kill those processes, relaunch. User confirmed the app now runs. Close the app window (not the terminal) to avoid orphans. Running `target\debug\paperrock.exe` alone shows a blank page (needs Vite); use `npx tauri build --no-bundle` and `target
elease\paperrock.exe` for standalone. Old notes follow for history.


- Builds and launches succeed; `paperrock.exe` runs with a healthy WebView2 child tree.
- From **my** (Claude's) shell, enumerating windows showed a visible, maximised "paperRock" window (renders correctly; screenshot of just that window showed the dark-theme welcome screen with sidebar and "Open folder").
- The **user** reported never seeing a window, even after minimising everything. When the user launched `npm run tauri dev` from their own terminal, a window enumeration (script in the old scratchpad: `find-window.ps1`) reported **"NO top-level windows for this process"** — that instance was stuck, a stale WebView2 state was suspected.
- Mitigations done: killed all stuck processes, changed identifier to `com.paperrock.app` (fresh data dir), set window `center` + `maximized`. After that, my launch had a window again, but the user had not yet confirmed seeing it before the session was reaped for memory pressure.
- **First thing to do next session:** ask the user to close heavy apps and run `npm run tauri dev` themselves; confirm whether a "paperRock" window appears (taskbar, Alt+Tab, Win+Tab for virtual desktops). If still no window, debug window creation (try `RUST_LOG`, `WEBVIEW2_USER_DATA_FOLDER`, a release build `npm run tauri build -- --no-bundle` and run `src-tauri\target\release\paperrock.exe`, or check Event Viewer/WebView2 runtime version 156.0.4314.58). Fallback only if the user agrees: add a local web-server mode so the app can run in a browser tab (larger change; not approved).
- **Do not claim the app works until the user confirms.** Verify with the checklist in §4 once the window is visible.

## 8. Next steps (in order)

1. Resolve §7 and get the user's confirmation that the MVP runs: open a folder, create a note, type, check the `.md` on disk matches, add a frontmatter property, Ctrl+K search.
2. Fix whatever the first real run reveals (editor markdown round-trip fidelity, autosave, tree refresh).
3. ~~Rust unit tests (path resolution, tree, search) and Vitest for frontmatter~~ done (`cargo test`, `npm test`). Still todo: editor round-trip test. Found+fixed: `resolve` accepted `/x` paths on Windows (RootDir).
4. **Milestone 2** (databases) — IN PROGRESS (slice 1 written 2026-11-07, NOT yet verified by user): collections = folder with `_schema.yaml` (fields: text/select/date/number/tags/checkbox, required, default, view, groupBy); sidebar shows ▦; table view (sort, filter, inline edit written back to frontmatter, required-field highlight) and drag-and-drop board; 6 templates (tasks, agents, skills, prompts, ADR, meetings) via ▦ button; code in `src/lib/schema.ts`, `src/components/Collection.tsx`, Rust `read_folder_notes`. Slice 2 (same day, unverified): body skeleton per template (`template:` in schema), field rules `pattern`/`maxLength` (skills/agents names `^[a-z0-9-]+$`, description <=1024), red outline + tooltip for problems, in-app raw YAML schema editor ("schema" button). Remaining for M2: none planned beyond user feedback; next is M3 (AI). Original item: `_schema.yaml` format, collection detection, table + kanban views, templates for README/ADR/meeting/agent/skill/prompt, frontmatter validation for `SKILL.md` and agent files.
5. **Milestone 3** (AI) — slice 1 written 2026-11-07, NOT verified by user: `src-tauri/src/ai.rs` (reqwest; Claude Messages API raw HTTP with `output_config.format` json_schema, default model `claude-sonnet-5-5`, effort low, no sampling params/forced tool_choice; Ollama `/api/chat` with `format` schema; notes >60k chars rejected, not truncated; note text wrapped in `<note>` as data), API key in Windows Credential Manager via `keyring` (env `ANTHROPIC_API_KEY` fallback), settings in app config dir `ai-settings.json`. UI: ⚙ AI settings dialog; "✨ Suggest summary & tags" panel on a note with per-field approve-diff; ✨ on a folder row = batch organise (progress, stop, review, Apply). Pure logic in `src/lib/ai.ts` (tested). Needs a real API key / Ollama run to verify; tests are offline only. M3 verified working by user (Claude path). Slice 2 (unverified): providers = claude | openai (any OpenAI-compatible: presets OpenAI/Gemini/OpenRouter/Groq/Mistral/Together + custom base URL; `chat/completions` with json_object mode) | ollama; live model lists (`list_models`: Claude `/v1/models`, OpenAI `/models`, Ollama `/api/tags`) shown as dropdowns in settings and on the ✨ panel for quick switching; keys per provider/host in Credential Manager (`openai:<host>`); `src/lib/providers.ts`. 6. **Milestone 4** (linking + history) — slice 1 written 2026-11-07, NOT verified by user: `[[wiki links]]` as an inline Tiptap node (`src/lib/wikilink.ts`; click opens, offers to create when missing; typing `[[x]]` converts via input rule), Rust `link_index` (`extract_links` skips code), `src/lib/links.ts` (resolve by name/folder/suffix, graph, backlinks, broken links, deterministic force layout), Backlinks panel under each note, ◉ graph view in sidebar. Also fixed two real editor bugs found by new jsdom round-trip tests (`src/lib/editor.test.ts`, shared `src/lib/editor-extensions.ts`): task lists were saved with blank lines between items, and `[[...]]` was escaped to `\[\[...\]\]` on save. Slice 2 (same day, unverified): git history via `git` CLI in `src-tauri/src/git.rs` (status/init/snapshot/log --follow/show, hex-only revs, no console flash; real-git integration test), History panel per note (enable history, Save version, compare then-vs-now line diff `src/lib/diff.ts`, Restore with auto-snapshots before and after), `[[` autocomplete popup (`src/lib/wikisuggest.ts`, `@tiptap/suggestion`, offers Create for unknown names). M4 code complete; needs user verification. 7. **Milestone 5** (agent integration) — M4 verified working by user. Slice 1 written 2026-11-07, NOT verified by user: (a) *Sync to Claude Code*: collections whose schema has `exportKind: agents|skills` (set by the Agents/Skills templates; older collections need it added via the schema button) get a "sync to Claude Code" panel; plan shows new/up to date/will update/edited outside; writes `~/.claude/agents/<name>.md` or `skills/<name>/SKILL.md`; never deletes; files not written by paperRock or edited since (FNV hash manifest in app config dir `claude-sync.json`) are unticked by default; Rust `claude.rs` (name validation), TS `src/lib/claudeSync.ts`, `SyncPanel.tsx`. (b) *MCP server*: separate console binary `src-tauri/target/release/paperrock-mcp.exe <workspace> [--allow-write]` (`src/mcp.rs`, `src/bin/paperrock-mcp.rs`, stdio JSON-RPC; tools list_notes/read_note/search_notes/get_links and write_note only with the flag; .md only, root-confined); smoke-tested over real pipes; connection commands shown in ⚙ dialog ("Connect agents (MCP)", `McpInfo.tsx`). `default-run = "paperrock"` is set in Cargo.toml because there are now two bins. MCP library (written 2026-11-07, smoke-tested on the real exe; main exe rebuild pending because the app was open): `src/library.rs` scans collections with `exportKind` (valid name + description only; first path wins on duplicates); MCP tools `list_library`/`get_skill`/`get_agent`, MCP prompts (`skill-<name>`/`agent-<name>`, optional `task` arg) and resources (`paperrock://skills|agents/<name>`), `instructions` in initialize so clients know to check the library; uses `serde_yaml`. Idea not built: per-project sync to a project's `.claude/`, other formats (Cursor rules, AGENTS.md). M5 slice 3 (2026-11-07, unverified by user): **semantic search** — `src/embed.rs` (chunk ~1200 chars, cosine, best chunk per note, incremental plan by content hash, rebuild when embedding model changes), settings `embed_provider`/`embed_model` (default ollama + nomic-embed-text; openai-compatible uses the chosen base URL/key), index cache JSON in app config dir `semantic/<hash of workspace>.json`, commands `semantic_status/reindex/search`, progress event `semantic-progress`, UI: Ctrl+K "text | meaning" toggle, ⚙ "Semantic search" section with Build/update index; verified embed request/response shape against the user's local Ollama (nomic-embed-text, 768-d). Not exposed over MCP yet (would need the MCP binary to read AI settings/keys). **Import/export** — `src/lib/export.ts` (markdown-it → standalone HTML; markdown → .docx via `docx`, tested by re-importing), `src/lib/import.ts` (mammoth browser build + turndown/gfm; table normalisation; images dropped), note header **Export** menu (HTML, Word, Markdown, Print/PDF via hidden iframe + system print dialog), sidebar ⤓ import (.docx/.html/.md/.txt → `Imported/` folder, unique names), Rust `export_write`/`import_read` (extension whitelists). PDF *import* not supported. Vitest tests with jsdom for editor/export. Milestone 5 code complete (user had verified up to M5 slice 2 as of start of M6; slice 3 untested by user).
8. **Milestone 6** (polish) — written 2026-11-07, NOT verified by user: (a) in-app dialogs replace every `prompt()`/`confirm()` (`src/lib/dialogs.ts` promise queue + `DialogHost.tsx`; `askText`/`askConfirm`, `allowEmpty`); (b) themes: `src/lib/theme.ts` (system/light/dark + 5 accents, localStorage guarded, applied in `main.tsx` before render), CSS variables via `data-theme`/`data-accent` in `index.css`, Appearance section at top of the ⚙ Settings dialog; (c) tabs (`lib/tabs.ts`, `TabBar.tsx`; Ctrl+W, middle-click close, restored per workspace from localStorage) and a split pane (`SplitPane.tsx`: independent editor/autosave, never editable in both panes at once, ⧉ on a tab) — editor refactored into `MarkdownEditor.tsx` (store-bound `Editor.tsx` wraps it); fixed bug: deleting `foo` also matched open `foobar.md` (`isUnder`); (d) installer: bundle target NSIS only, MCP shipped as sidecar `externalBin: binaries/paperrock-mcp`; `scripts/prepare-mcp.mjs` (`--stub` creates the placeholder tauri-build requires; full mode builds + copies real exe, honours `CARGO_TARGET_DIR`); `npm run package` builds the installer; beforeDev/BuildCommand run the stub step. If the app is running, package with a different target dir: `CARGO_TARGET_DIR=C:/Prj/paperRock/src-tauri/target-pkg npm run package` (installer lands in `<target dir>/release/bundle/nsis/`). Not built: pane resizing, drag-to-reorder tabs, more than one split. Add a file watcher and SQLite FTS index before or during milestone 3.

## 9. Working agreements

- The user approved the plan; milestone 2 start was offered but not yet confirmed — confirm before starting large new work.
- Confirm before hard-to-reverse or system-level actions (installs, deleting, killing processes that aren't ours).
- Keep UI responsive and Notion-like; prefer plain-text-on-disk and never lock the user into a proprietary format.
- Original planning file (outside the repo): `C:\Users\Mac\.claude\plans\1-tauri-2-both-3-luminous-dijkstra.md`.

### M6 packaging status (2026-11-07)
`npm run package` WORKS and produces `src-tauri/target/release/bundle/nsis/paperRock_0.1.0_x64-setup.exe` (~3.2 MB, MCP server bundled as a sidecar and installed next to the app as `paperrock-mcp.exe`).

On the user's machine the router DNS intermittently fails to resolve github.com / release-assets.githubusercontent.com, which made Tauri's own NSIS download fail (`No such host is known`, os error 11001). Workaround done once: downloaded the two files this Tauri CLI pins (nsis-3.13.zip SHA1 db14f8af2ea346b786c6ae19343f61aaf5e09b8e, nsis_tauri_utils.dll v0.5.3 SHA1 75197fee3c6a814fe035788d1c34ead39349b860; hashes verified) with curl retries and placed them in `%LOCALAPPDATA%\tauri\NSIS` (the NSIS tree plus `Plugins\x86-unicode\additional\nsis_tauri_utils.dll`). They are cached now, so later runs need no network.

Close the app before packaging (a running exe blocks the build), or set `CARGO_TARGET_DIR=C:/Prj/paperRock/src-tauri/target-pkg`. The installer has NOT been run by the user yet.

## 10. Milestone 7: shared agent memory (started 2026-11-09)

Goal: paperRock as the local "shared brain" for Claude and other agents (preferences, corrections, lessons, project context, a private growth profile), served over the same MCP server. Decisions made with the user: write modes (review / balanced / auto) with per-memory attention tiers (`surface: always|digest|silent`) and a periodic "what changed" digest; the vault is a separate folder (own git repo, default `~/paperRock-memory`); profile/growth notes never leave the machine by default.

**Built (steps 1-2, NOT verified by the user):** `src-tauri/src/memory.rs` (vault layout `<type>/<slug>.md`, `_inbox/`, `_trash/`, `_vault.yaml` holding the mode, generated `INDEX.md`; secret guard; duplicate/similar detection; agents cannot loosen `share`; briefing/recall; import of `~/.claude/projects/*/memory`), MCP tools `memory_briefing/recall/remember/confirm/forget`, prompt `memory-briefing`, resource `paperrock://memory/briefing`, CLI `paperrock-mcp [workspace] --vault <dir> [--trust local|cloud] [--allow-write]` and `--vault <dir> --briefing [--project p]` (for a SessionStart hook). Trust: `share: any | local-only | never`; cloud clients (default) get only `any`; `--trust local` also gets `local-only`; `never` is never served. App side: Tauri commands `memory_info/setup/set_mode/import_claude`, ⚙ Settings "Agent memory" section (`MemorySettings.tsx`, `memoryCommands` in `lib/mcp.ts`). Note: imported user-profile notes are `local-only`, so cloud Claude will not see them until promoted.

**Step 3 built (2026-11-09, NOT verified by the user; step 1-2 loop was verified: user connected Claude Code and a memory saved):** inbox + digest. Rust `memory.rs`: `list_all`, `approve` (replaces same-named saved memory; cannot loosen an existing stricter `share`), `reject` (-> `_trash/proposal-*`), `edit` (the user may change anything incl. share/type), `digest` (new/updated since `last_review` via file mtime, `always` names, stale = 90+ days unconfirmed, `due` after `digest_days`, default 7, 0 = off), settings kept in `_vault.yaml` (`mode`, `last_review`, `digest_days`; unknown keys preserved). Tauri commands `memory_list/digest/approve/reject/edit/confirm/forget/mark_reviewed/set_digest_days`. UI: 🧠 button in the sidebar (shown once a vault exists, badge = proposals + changes when a review is due) opens `MemoryPanel.tsx` (tabs Inbox / What changed / All memories; editable cards; reminder cadence select); changed `surface: always` memories raise a notice bar on app start (`refreshMemory(true)` in the store). Pure helpers in `src/lib/memory.ts` (tested).

**Step 4 built and VERIFIED by the user (2026-11-09; a fresh Claude Code session recalled saved memories and project details from the briefing):** `src-tauri/src/claude_setup.rs` + `ClaudeSetup.tsx` (inside the Agent memory section). Installs a Claude Code `SessionStart` hook in `~/.claude/settings.json` running `paperrock-mcp --vault <v> --hook [--trust local]` (reads the hook JSON on stdin, project = basename of `cwd`, prints the briefing, always exits 0) and a marked block (`<!-- paperrock-memory:start/end -->`) in `~/.claude/CLAUDE.md` telling Claude when to `memory_remember` / `memory_recall`. Shows the exact change first; backs up the user's original once (`*.paperrock-backup`, only from a file paperRock hasn't edited); recognises only its own entries (exe name + `--hook`); a settings.json that isn't valid JSON is never touched; "Turn off" removes only ours. serde_json now has `preserve_order` so key order in settings.json is kept. Default briefing is cloud-safe (no local-only notes). The hook command points at the paperrock-mcp.exe next to the running app, so from a dev/`target-pkg` build it points there; reinstall from the installed app to repoint.

**Step 5a built (2026-11-09, NOT verified by the user): project profiles + lessons.** Memory gained `trigger` (lessons: when it applies; matched by recall at weight 4, shown as `(when: ...)` in the briefing). The briefing shows the *body* of `project`-type memories whose scope is the current project (hook passes the cwd folder name). MCP prompt `save-lessons` (`memory::lessons_prompt`) turns a session's mistakes/corrections into triggered lessons. `memory::projects()` (distinct `project:<name>` scopes), `project_block()` generates a project's CLAUDE.md block from **shareable (`share: any`) notes only, never profile/growth** (a CLAUDE.md is often committed), written between `<!-- paperrock-project:start/end -->` markers by `claude_setup::put_block` (generic; backs up once; rest of the file untouched). Tauri: `memory_projects/project_preview/project_write/create`. UI: MemoryPanel tabs now Inbox / What changed / Projects / All memories; `ProjectsView.tsx` (per-project notes, add note, Generate CLAUDE.md with preview then folder picker), `MemoryForm.tsx` (user-written memory, saved as user-stated), trigger field on lesson cards. The CLAUDE.md snippet now mentions triggers and save-lessons (reinstall in Settings to refresh the user's copy).

**Step 5b built (2026-11-09, NOT verified by the user): growth profile + monthly review.** `src-tauri/src/growth.rs` + `GrowthView.tsx` (Growth tab in the memory panel). On-demand "Analyse my memories" (`memory_analyse`): builds a note digest (<= 24k chars, newest first, expired and existing growth excluded), calls the model through the new generic `ai::complete_json` (Claude json_schema / Ollama `format` + `num_ctx 16384` / OpenAI json_object), then `clean()` keeps only entries that cite >= 2 *real* notes (evidence names are matched tolerantly: type prefixes, quotes, extra words), corrects `trend` against existing growth entries, caps at 6; `apply()` writes them as `growth` memories (`share: local-only`, tags = kind strength|watch-out|growth, body = Observed / Evidence / Trend / Try) which ALWAYS go to the Inbox. Privacy: runs on local Ollama by default (`analysis_settings`); a cloud provider only if the user ticks "allow" (`allow_cloud_analysis` in memory-settings.json), and then only `share: any` notes are sent (local models see everything except `never`); a localhost OpenAI-compatible URL counts as local. A separate model can be chosen for the analysis (`analysis_model`). Digest gained `growth_due` (30+ days since `last_analysis`, >= 10 notes, reminders on) which adds 1 to the 🧠 badge. Verified against the user's real Ollama: llama3.2 (3B) gives shaky patterns; the 14B Qwen2.5-Coder gave a grounded multi-note "Testing habits" entry; qwen3-coder:30b runs out of GPU memory on this machine (error is surfaced cleanly). Live check: `cargo test --lib live_ollama -- --ignored --nocapture` (env `PAPERROCK_OLLAMA_MODEL`).

**Step 5b fix (2026-11-10):** notes are shown to the model with short ids (`[N3] name`) and it cites ids (long free-text citations made a 14B model's entries all fail the evidence check). Live check on the user's real vault: the model now cites cleanly but still restates single notes, so the >= 2 notes rule keeps none (the vault holds mostly owner-preference notes, not mistakes/corrections). `AnalysisResult.returned` lets the UI tell "model found nothing" from "none survived the checks". Diagnostic: `PAPERROCK_VAULT=... cargo test --lib live_vault -- --ignored --nocapture`.

**Step 6 built (2026-11-10, NOT verified by the user):** (a) *Semantic recall over MCP* (`src-tauri/src/semantic_memory.rs`): `memory_recall` blends keyword score with cosine similarity from the user's LOCAL Ollama embeddings (read from the app's `ai-settings.json`; only when `embed_provider == ollama` and the URL is local, never cloud); vectors cached in `<vault>/_embeddings.json` keyed by content hash; 12 s timeout, silent fallback to keywords; thresholds on real nomic-embed-text numbers (related ~0.63, unrelated ~0.40-0.42): floor 0.45, semantic-only match >= 0.58. Privacy filters (share/scope/expiry) apply before ranking. (b) *Health* (`memory::health`, `HealthView.tsx`, Health tab): duplicates/overlaps, expired, stale (90+ days), low confidence, never recalled (30+ days old); recall counts live in `<vault>/_stats.json`; `.gitignore` in the vault excludes `_stats.json`, `_embeddings.json`, `*.tmp`. No contradiction detection (would need a model; not built). (c) *Other platforms*: `memory::TARGETS` (claude CLAUDE.md, agents AGENTS.md, cursor `.cursor/rules/paperrock-memory.mdc` with alwaysApply frontmatter written only for new files, copilot `.github/copilot-instructions.md`, gemini GEMINI.md); the project export picks a target; same shareable-notes-only rule and marker block. Not built: reading memory from those tools at runtime (they only get the exported block; only MCP clients get live memory).

**User feedback (2026-11-10):** steps 3-6 tested by the user and working well; the only miss was the growth analysis returning "not enough" (data-limited: the vault holds preference notes, few lessons/corrections). Response: the CLAUDE.md block now tells Claude to offer `save-lessons` once after long sessions or repeated corrections (users must reinstall the block in Settings to get it). The >= 2 notes rule was left as is; revisit (e.g. allow single-note strengths) only after real lessons exist.

**Settings redesign (2026-11-10, NOT verified by the user):** the single long Settings scroll is now `SettingsDialog.tsx`: left nav (Appearance / AI provider / Search / Agent memory / Connect notes), one section at a time, remembers the last section (localStorage, guarded) and can be opened on a section with `store.openSettings("memory")`; first ever visit opens on Agent memory if setup is unfinished. `AiSettings` now only renders the AI or Search view and is kept mounted so unsaved edits survive switching. Agent memory is a guided checklist (`lib/memorySetup.ts` pure `setupSteps`, `lib/useMemorySetup.ts` hook): vault -> connect Claude Code -> load automatically, with the first unfinished step opened, a progress bar, an "All set" state and the rarely-used controls (write mode, include local-only, import, JSON/briefing commands) under "Advanced". New Rust `claude_setup::mcp_registration` reads `~/.claude.json` read-only to say whether the memory server is registered (name-agnostic: any server whose command contains `paperrock-mcp`; global or per-project) and whether it points at THIS app's exe and vault ("none" | "current" | "stale" | "unknown"), exposed as `claude_mcp_status`. Note: Claude Code stores the user's registrations per project in `~/.claude.json`.

**Design audit with UI UX Pro Max (2026-11-10, NOT verified by the user):** the user put the clone at `ui-ux-pro-max-skill/` so Claude could use it. Audited first (MIT; Python scripts have no network/subprocess/file-write/eval; its CLI only copies a skill folder into `.claude/skills`, no hooks or settings edits) and used WITHOUT installing: `python ui-ux-pro-max-skill/.claude/skills/ui-ux-pro-max/scripts/search.py "<query>" --design-system -p paperRock` (add `--domain ux|style|color|typography|landing`, never `--persist`/`--force` without asking). Its pre-delivery checklist exposed real gaps, fixed: white text on accent buttons failed 4.5:1 (blue 3.88 light / 3.01 dark, green 2.13 dark) -> `--on-accent` token (white in light, #111 in dark) + darker light accents (blue #1e73c6, green #20845d, orange #b25d07), `.text-on-accent` replaces `text-white`; `--danger`/`--warn` tokens replace #e5484d/#d97706 and `text-red-500`; `--fg-dim` light #6b685f (was 4.32 on the sidebar, 3.92 on hover); global pointer cursor for buttons/selects/summaries (Tailwind 4 resets it); `prefers-reduced-motion` guard; sidebar toolbar glyph-emoji buttons replaced by `components/icons.tsx` SVG `IconButton` with aria-labels. Not yet done: other emoji used as controls (✨, ⧉, ×), a 44px touch target pass, responsive widths below 768px, Atkinson Hyperlegible/other type choice, a landing page.

**Sidebar header fix (2026-11-10, source done, exe not yet rebuilt):** seven icon buttons in one row squeezed the workspace name to ~12px; the header is now two rows (full-width workspace name; then create actions on the left, utilities on the right).

**Concept reference (2026-11-10):** skillsaggregator.com (page fetched with curl; fetch tool could not resolve it) = curated, security-scanned catalog of 500+ Claude skills/MCP servers with trust tiers (Anthropic-official / vendor / community / in-house), an in-browser "Skill Checker" (they say it applies NVIDIA SkillSpector rules; unverified), one-click install (copy command or download folder), "Ask AI" search, collections, $99/year after a 2-day trial. Its core idea is trust before install. Proposal for paperRock: a LOCAL skill checker + provenance + import + safe sync (see conversation); never claim "safe", report findings.

**Claude Code registration fix (2026-11-10):** Claude Code stores `claude mcp add` (default "local" scope) per project in `~/.claude.json`, so re-running the add command after the exe path changed fails with "already exists", and a registration only works in the project it was made in. Settings > Agent memory now offers "Connect for me / Fix it for me": `claude_setup::mcp_fix_plan` (pure, tested) lists `claude mcp remove <name> -s local` per stale project (run with that project as cwd) or `-s user`, then `claude mcp add paperrock-memory -s user -- <exe> --vault <vault> [--trust local]`; the UI previews the exact commands and `run_mcp_plan` runs them with the real `claude` CLI (found on PATH; a missing folder is skipped, a failed add stops with the error). Manual command now includes `-s user`.

**Housekeeping:** a third-party clone `ui-ux-pro-max-skill/` (own .git, github nextlevelbuilder/ui-ux-pro-max-skill) appeared in the project root on 2026-11-10 01:20; not created by Claude's work on paperRock and left untouched. vitest now only runs `src/**/*.test.*` (vite.config.ts) and oxlint ignores that folder, dist and src-tauri (.oxlintrc.json) so its tests/lint don't pollute ours.

**Remaining:** nothing planned for M7 beyond user feedback. Ideas: contradiction check with a local model, merge-duplicates action, per-client MCP access scopes, memory over MCP for non-Claude clients with `--trust` presets, installer test of the hook path.

older text: step 5b growth profile + monthly review (on-demand "analyse my memories" proposing `growth` entries to the Inbox; default model = local Ollama, cloud only if the user turns it on; entries local-only by default). Then step 6; older text: step 5 lessons, project profiles (generate a project's CLAUDE.md), growth profile + monthly review; step 6 consolidation/health view (stale, contradictory, never-recalled), other-platform adapters (AGENTS.md, Cursor rules), semantic recall over MCP.


---

## 11. Launch plan: putting paperRock out for the public (discussed 2026-11-10/11, NOT started)

The user's goal: learn from how a comparable product launches, then adapt it to paperRock: the **wording** that captures what the audience wants, a **site** where people can see it, and **where it lives / is downloaded** (GitHub vs a site). No monetisation needed; "if there is no audience, maybe people can benefit". The features of the reference product are a *separate* conversation.

### 11.1 The reference: skillsaggregator.com
Fetched with curl on 2026-11-10 (fetch tool could not resolve the host). What it is: a curated catalog of 500+ Claude skills and MCP servers; every entry security-scanned (they say with the NVIDIA SkillSpector ruleset; unverified), provenance tiers (Anthropic-official / vendor / community / in-house), a **Skill Checker** that runs in the browser (nothing uploaded; grade + SAFE/CAUTION), one-click install (copy command or download folder), "Ask AI" search, collections, creators, weekly hot picks, $99/year after a 2-day trial.
How its page sells (the part to copy): outcome-plus-number headline ("500+ Secure skills for Claude"); a trust subline; a fear-based problem line ("Skills are everywhere. Safe, vetted ones aren't.") with concrete harms; four benefit tiles; a stats strip; "From 'which skill?' to installed in three steps" (Find / Scan / Install); a "Straight answers" FAQ that handles objections (isn't it free on GitHub? affiliated with Anthropic? cancel? is my data safe? does it work with my setup?); one CTA repeated; a free tool as proof; an honest footer ("independent; Claude is a trademark of Anthropic"); a recurring content engine (weekly picks, creators, submit-a-skill). Lesson: people pay for curation and trust, not for the files.
Other launch reference from the design skill repo: one-sentence description, screenshot, one-command install, support list for many tools, MIT, donate button, language READMEs, listings in skill directories ([tessl](https://tessl.io/registry/skills/github/nextlevelbuilder/ui-ux-pro-max-skill), [agentskill.sh](https://agentskill.sh/@nextlevelbuilder/ui-ux-pro-max), [mdskills](https://www.mdskills.ai/skills/ui-ux-pro-max)).

### 11.2 Honest positioning (competition exists)
Memory MCP servers already exist: [Basic Memory](https://mcpservers.org/hi/servers/basicmachines-co/basic-memory) (local markdown, Claude Code plugin, AGPL), [claude-memory-mcp](https://claudelog.com/claude-code-mcps/memory-mcp/) (one plain file in the repo), Anthropic's reference knowledge-graph memory server, plus smaller markdown-vault servers. "Markdown memory over MCP" alone is not a pitch. paperRock's differentiators: a **desktop app** (not just a server); an **approval inbox** (nothing is remembered without consent, three write modes); **privacy tiers** (`local-only`/`never`; cloud clients never see personal notes; secrets refused); **guided one-click Claude Code setup** that previews the exact change, backs up, and can be undone; Health view; project exports for CLAUDE.md/AGENTS.md/Cursor/Copilot/Gemini; growth profile that stays local. Their pitch is "trust"; ours is **control and privacy**.

### 11.3 How their moves map to paperRock
| Their move | paperRock version |
|---|---|
| Outcome + number headline | Outcome only, no invented numbers |
| Fear-based problem line | "Your AI forgets you every session; the memory it has is locked in one tool, unreadable and not portable." |
| Four benefit tiles | Yours / Private by default / You stay in control / Works across tools |
| Find - Scan - Install | Install - Connect (one click) - Work (Claude starts every session knowing you) |
| FAQ for objections | "Doesn't Claude already have memory?", "What does it change on my computer?", "Is anything sent anywhere?" |
| Free tool as proof | A 60-second screen recording: correct Claude once; the next session remembers |
| Honest footer | Independent; "Claude" is a trademark of Anthropic; runs on your machine, no account |
| Content engine | Changelog + short posts of real lessons saved; shareable "packs" later |
Skip their stats strip and pricing; use true facts only: 100% local, no account, plain `.md` files, MIT.

### 11.4 Draft copy (first pass, edit freely)
- **Headline:** Give every AI you use the same memory, and keep it on your machine.
- **Subline:** paperRock is a local notes and memory app. Claude Code, Cursor and other AI tools read what they've learned about you. You approve what they add.
- **Problem:** AI assistants start every session from zero. The memory they do have is locked inside one tool, you can't read it, and you can't take it with you.
- **Tiles:** *Yours*: plain markdown files in a folder you own, with git history; no account. *Private by default*: personal notes never reach cloud models unless you allow it; secrets are refused. *You stay in control*: review, edit or reject what an AI wants to remember; every change is undoable. *Works across tools*: one memory for Claude Code and any MCP tool, plus exports for AGENTS.md, Cursor, Copilot and Gemini.
- **Three steps:** 1 Install paperRock. 2 Connect Claude Code (one click; it shows exactly what changes). 3 Work as usual: corrections become lessons, and every session starts already knowing you.
- **FAQ to write:** What does it change on my computer? (two files in your Claude folder, after a preview; backups; one click removes only what it added.) Is anything sent anywhere? (no account; personal notes are withheld from cloud models; meaning search uses your local Ollama.) Doesn't Claude already have memory? (it is per-tool and not yours to read, edit or carry.) Which tools work? (Claude Code via MCP + hook; others via MCP and exported files.) Is it affiliated with Anthropic? (No. Claude is a trademark of Anthropic.) Which systems? (Windows today.) Is it free? (Yes, MIT.)

### 11.5 Where it lives (options)
- **GitHub only** (repo + Releases): free, code visible (important: it edits the user's Claude config), but a README is weak marketing.
- **GitHub + GitHub Pages site (recommended):** free static landing page; Download button links to the latest Release; README links to it. Custom domain (~$10-15/yr) only if interest appears.
- **Package managers** (winget, Scoop): later, once there is interest. **Microsoft Store:** auto-signs, but extra MSIX packaging work; later.
- **Windows SmartScreen** warns on unsigned installers. Options: SignPath Foundation (free for open source), Azure Trusted Signing (~$10/month), or publish SHA256 checksums plus a short "More info > Run anyway" note.
- **Announce:** Claude/MCP communities, Show HN, r/ClaudeAI and r/LocalLLaMA (check self-promotion rules), MCP server directories/awesome lists, X. Keep it free; donations/Sponsors optional later.

### 11.6 Decisions still needed from the user
1. **Licence** (recommended MIT: trust is the product and people are letting it edit their Claude config; Basic Memory is AGPL). 2. **Name**: is "paperRock" final? Needs a trademark/availability check. 3. **Publisher**: GitHub account/handle, and whether the user's name appears on the site. 4. **Lead audience** (recommended: heavy Claude Code/Cursor users tired of repeating themselves; secondary: note-takers who want AI-ready notes).

### 11.7 Pre-publish checklist and the asset list
- Repo: LICENSE; README rewrite (hero, GIF, install, how it works, what it changes, privacy, FAQ, disclaimer); remove personal paths/data; `.gitignore` the `ui-ux-pro-max-skill/` clone; GitHub Actions to build the Windows installer on tag (optionally macOS/Linux) and attach SHA256; CHANGELOG; CONTRIBUTING/SECURITY notes.
- Product: test the installer on a clean machine; first-run walkthrough (reuse the memory checklist); finish the design pass (see "Suggested next steps").
- Assets (capture together with the user): a 60-second screen recording (correct Claude -> lesson saved -> next session remembers), screenshots of Inbox / Settings checklist / Health / project export, an icon/logo, a social preview image.
- Site: one page in `site/` (hero, problem, tiles, 3 steps, FAQ, footer disclaimer, Download + GitHub buttons), generated with the design skill (`--domain landing`) and checked against its pre-delivery checklist (contrast >= 4.5:1, focus states, reduced motion, 375/768/1024/1440px).
- Trademark wording: independent project, not affiliated with Anthropic; "Claude" is a trademark of Anthropic.

### 11.8 Parked: ideas borrowed from the reference product (a separate conversation)
**Skill Checker + provenance** for the Skills/Agents collections: local, offline scan before a skill/agent enters the library or syncs to `~/.claude` (prompt-injection phrases, reading keys/.env, network calls to unknown hosts, destructive commands, obfuscation, overly broad tool grants, hooks); report findings with evidence and a risk level, **never claim "safe"**; record origin (URL, commit, licence, date), trust tier and last scan on each skill; import from a GitHub link with the scan shown first; safe sync that skips/warns on unscanned items; library health (duplicates, unused, stale upstream); shareable packs (skills + agents + starter memories + scan report); an open `registry.json` of community-vetted skills in the repo instead of a hosted store. Recommended as the first slice if/when built, because it matches the user's own rule about unknown tools and demos well.
