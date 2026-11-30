# paperRock: history (milestones 1-6, early sessions)

> Moved out of PROJECT.md on 2026-11-30 to keep the always-loaded brief small. Historical; the current state is PROJECT.md "RESUME HERE".

### Latest session (2026-11-11): design review fixes + Claude Code mod (NOT verified by the user)
- Commits: `30570c4` checkpoint (all M7 work, `ui-ux-pro-max-skill/` now git-ignored), `dc8d2b1` design-review fixes.
- Design review (design-superpowers:design-review) fixed: white-on-accent contrast left in the watch-out tag and setup badges (new `--on-warn` token); sidebar tree rows and note tabs keyboard-operable, hover-only row actions also show on focus (`.row-actions`); emoji controls (✨ ⧉ × ✕) replaced by SVG icons (`icons.tsx`: x, trash, wand, split, check, chevrons, dot; IconButton now 32px, accepts className/size/danger); Memory panel: Approve/Reject on the collapsed row, undo toast, description-first titles, scope picker (`splitScope`/`joinScope`), date input for expiry, Review/Library tab groups; `useDialog` (focus trap, Escape, restore focus, aria-modal) on the Memory and Settings dialogs; `friendlyError()` (`src/lib/errors.ts`) everywhere a raw `String(e)` was shown; `--danger-bg`/`.error-box` replace hard-coded red.
- Rust: `memory::unapprove` (restores the replaced version from `_trash/replaced-<slug>.md`) and `memory::unreject`; Tauri `memory_unapprove/unreject`; `paperrock-mcp --vault <v> --inbox | --approve <id> | --reject <id> | --undo-approve <id> | --undo-reject <id> | --mark-reviewed` (JSON out; deliberately NOT MCP tools: only the person approves).
- **Claude Code mod `paperrock-inbox`** at `C:\Users\Mac\.claude\dev-mods\3518e65f-53e9-460c-a063-a21b4e7b6ba0\paperrock-inbox\` (session dev-mods folder; copy it somewhere permanent before sharing): card under each `memory_remember` call with Approve/Reject/Undo, band above the prompt while proposals/watch-outs wait, `/inbox` pane, status-line count; finds exe + vault from `~/.claude.json`; denies Bash/PowerShell calls running the review flags and Write/Edit into the vault. `claude plugin validate` passes, `claude plugin test` 2/2. The user plans to make a repo for it (name of the app not final).
- Rebuild gotcha: running Claude Code sessions keep `target-pkg/release/paperrock-mcp.exe` open as their MCP server. Don't kill them: rename the exe aside (`paperrock-mcp.exe.old-<stamp>`, Windows allows renaming a running exe) and build; delete the `.old-*` files once those sessions have restarted.

---

## 1. What we are building

A **local, single-user desktop app for managing markdown files, mainly for projects.**

User's original requirements (verbatim intent):
1. Looks and feels like Notion, or better.
2. Edits like Word (WYSIWYG) but the output is markdown.
3. Works as a database for agents, skills, etc. (typed collections of markdown files).
4. Can summarise and categorise markdown.
5. "Brainstorm what else it should be able to do" (see §3).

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
