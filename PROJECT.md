# paperRock — Project Brief & Handoff

> Full context for continuing work from `C:\Prj\paperRock`. Read this first. It records the user's goals, every decision made, the approved plan, what is built, the environment gotchas hit so far, and what to do next.

---

## RESUME HERE (last updated 2026-11-30)

> This file is kept short because it loads every session. Background lives in `docs/` (see "Detail on demand" at the end); read those only when a task needs them.

### Session 2026-11-30 (later): a11y fixes, rescan statuses, bulk undo (NOT verified by the user in the app)
- `/a11y-audit` (library command; scanner scripts reviewed first: stdlib, read-only) run on `src/`: fixed label associations (AiSettings, SemanticSettings), AiPanel model select name, keyboard-operable Collection table (title + sortable headers are buttons, `aria-sort`), MemoryPanel heading levels. Report: `a11y-report.md`. ~80% of the scanner's raw findings were false positives on React components (per-file landmark checks, implicit `<label>` wrapping).
- **Rescan only highlights new entities:** imports now store `source_hash` (FNV of normalised description+body, `library::fingerprint`) in the item's frontmatter; `write_vault_item_ext` preserves it on later edits. `skills_engine::import_status` classifies each scanned entry: new / duplicate (same body under another name, in the library or earlier in the scan) / up-to-date / update (changed upstream, your copy untouched) / edited (you changed it, upstream didn't) / conflict (both) / changed (legacy import, cause unknown) / clash (name belongs to another source or to your own entry). UI (`lib/importStatus.ts`): view chips (Needs attention default, New, Changed, Already in library, Duplicates, All); only clean new + safe updates pre-ticked. Live dry run on the real vault vs `C:\Prj\agent-skills`: 964 entries, 948 up-to-date, 16 new (`live_rescan` ignored test).
- **Inbox batch decisions:** checkboxes on inbox cards + "Select all / Approve selected / Reject selected" bar (shown with 2+ proposals); confirm only when some proposals replace saved memories; toast Undo reverses the whole batch. Rust `memory::bulk(action: approve|reject|unapprove|unreject)` runs the same rules as the single actions (share can't loosen, replaced version kept) with one index rebuild and ONE git snapshot; Tauri `memory_bulk`. Deliberately not an MCP tool (only the person approves).
- **Bulk CRUD:** bulk delete now returns what moved to `_trash/` and the toast offers Undo (`library::restore_vault_items`, Tauri `vault_skills_restore`; paths validated, never overwrites). Bulk bar gained "Select all from source…" (removes a whole import in two clicks).

### Session 2026-11-30: agents + slash commands in the library, better library search (NOT verified by the user in the app)
- Import scanner (`skills_engine::discover_in_dir`) now also finds Claude Code style **flat agents** (`.md` with frontmatter below any `agents/` folder) and **slash commands** (`.md` below any `commands/` folder; `argument-hint`, `allowed-tools`). Skips README/CLAUDE/TEMPLATE etc., files without frontmatter, and docs-site mirrors (`title` without `name`). Dry run on `C:\Prj\agent-skills`: 694 skills, 121 agents, 149 commands (before: 0 agents, 0 commands). Rerun: `PAPERROCK_SCAN_DIR=C:/Prj/agent-skills cargo test --lib live_scan_dir -- --ignored --nocapture`.
- New library kind `commands` (vault `commands/<name>.md`, `Item.argument_hint`, `library::KINDS/is_kind/singular`, memory links `command:<name>`). MCP: `get_command(name, arguments)` fills `$ARGUMENTS`; `list_library` takes `kind: commands`.
- `list_library` search is now word-based and ranked (`library::search`): each word matched separately with loose endings, name > tags > category > description, full matches first then partial; "excel" no longer matches "excellence"; an unknown category lists the real ones; a getter miss names the right kind or the closest names. In-app search also matches words separately.
- UI: Commands tab, "+ New command", tools/model/argument-hint fields, import panel labels. Hooks in those repos (scripts + hooks.json) are deliberately NOT imported (executable code; needs the Skill Checker idea in docs/LAUNCH-PLAN.md §11.8 first).

### Where things stand
- **All six planned milestones and the added Milestone 7 (agent memory) are built.** Stack: Tauri 2 + React 19 + TypeScript + Tiptap + Tailwind 4 + zustand; Rust backend; MCP server as a separate binary (`paperrock-mcp.exe`).
- **Tests (all passing at last run):** Rust `cargo test --lib` = 148 passed + 5 `#[ignore]` live tests (Ollama / real vault); frontend `npm test` = 160 passed (27 files); `npx tsc -b` and `npx oxlint` clean (2026-11-30).
- **Verified by the user (said so in conversation):** the app opens and runs; M1-M4; M5 slices 1-2 (sync to ~/.claude, MCP library); the whole of M7 as it was built: vault + MCP tools + write modes, Inbox + "what changed" digest, Claude Code session-start hook (a fresh session recalled saved memories and this project's details), projects + lessons + `save-lessons`, Health tab, other-platform exports, the redesigned Settings (left nav + checklist), and the one-click "Fix it for me" Claude Code registration ("just perfect"). The user also said the new look is better.
- **Known weak spot:** the Growth analysis said "not enough" on the user's real vault. Cause is data, not a bug: 11 mostly-preference notes, so the model restates single notes and the >= 2-notes rule rejects them (see docs/MEMORY-MILESTONE.md). Improves once real lessons exist (the CLAUDE.md block now asks Claude to offer `save-lessons` after long sessions; user must reinstall that block in Settings to get it).
- **Never explicitly confirmed by the user:** the NSIS **installer** (`npm run package`) has been built but never run; M5 slice 3 (meaning search in Ctrl+K, import/export docx/html) and M6 (themes, tabs, split view, in-app dialogs) were reported working only in the sense that the app ran; nothing was reported broken.

### Build state (important)
- Latest exe: `C:\Prj\paperRock\src-tauri\target-pkg\release\paperrock.exe` (+ `paperrock-mcp.exe`), rebuilt 2026-11-30 11:40 with everything up to commit `1485651`. Claude Code's MCP registration and session-start hook both point at this `target-pkg` MCP exe, so a rebuild updates Claude Code without reinstalling.
- An **installed copy** exists at `C:\Users\Mac\AppData\Local\paperRock\` (its `paperrock-mcp.exe` was running on 2026-11-30, probably for another client via the IDE hub). It is older than today's work: the Start-menu app lacks the 2026-11-30 features until `npm run package` + reinstall. Old builds rewrite library items without `source_hash` (an edit there makes that item show "Differs from your copy" on rescan; harmless).
- To rebuild: the user must **close paperRock first** (a running exe locks the file; never kill their window). Then from `C:\Prj\paperRock` in Git Bash: `export PATH="$PATH:$HOME/.cargo/bin" CARGO_TARGET_DIR="C:/Prj/paperRock/src-tauri/target-pkg"; node scripts/prepare-mcp.mjs; npx tauri build --no-bundle`. Check first with PowerShell `Get-CimInstance Win32_Process | ? Name -eq 'paperrock.exe'`. An exe launched by Claude from its own shell can hold the WebView2 profile and make the user's launch flash and close: never launch the app unless asked, and close it after.
- Installer: `npm run package` (NSIS; MCP server bundled as a sidecar). NSIS 3.13 + `nsis_tauri_utils.dll` are cached in `%LOCALAPPDATA%\tauri\NSIS` (hash-verified) because the user's router DNS intermittently fails for GitHub hosts. Not yet run by the user.
- The user's Claude Code registration of the memory server is now **user-scope** and points at the `target-pkg` exe (created by the in-app "Fix it for me"). A different exe path later => Settings shows "Reconnect Claude Code" => one click fixes it. The session-start hook in `~/.claude/settings.json` also points at that exe (backups: `settings.json.paperrock-backup`, `CLAUDE.md.paperrock-backup`).
- The memory vault is `C:\Users\Mac\paperRock-memory` (own git repo; settings in `_vault.yaml`; `_stats.json`/`_embeddings.json` are git-ignored caches). App config lives in `%APPDATA%\com.paperrock.app` (`ai-settings.json`, `memory-settings.json`, `claude-sync.json`). Ollama models on the user's machine: llama3.2 (the AI-settings model), a Qwen2.5-Coder 14B GGUF (good for the growth analysis), qwen3-coder:30b (runs out of GPU memory), nomic-embed-text and mxbai-embed-large (embeddings).

### Gotchas worth remembering (older ones: docs/HISTORY.md §6)
- **Never write files with Python/bash heredocs when the text has backslashes or both quote types**: escapes get mangled and shells give "unexpected EOF". Use the Write tool to create a script file (raw strings) and run it, or use the Edit tool.
- **DNS is flaky on the user's network** (GitHub hosts, uupm.cc, skillsaggregator.com). The WebFetch tool fails with ENOTFOUND; `curl` with retries usually gets through.
- **Claude Code stores `claude mcp add` registrations per project** (local scope) in `~/.claude.json`; re-adding after the exe path changes fails with "already exists". The app now handles this (`claude_setup::mcp_fix_plan` / `run_mcp_plan`).
- Tailwind 4 resets button cursors: a global pointer-cursor rule lives in `src/index.css`. Use the tokens `--on-accent`, `--danger`, `--warn` and class `text-on-accent` (contrast-checked) instead of `text-white` / hard-coded reds.
- `vite.config.ts` scopes vitest to `src/**/*.test.*`; `.oxlintrc.json` ignores `ui-ux-pro-max-skill/`, `dist/`, `src-tauri/`.
- A third-party clone `ui-ux-pro-max-skill/` (github nextlevelbuilder/ui-ux-pro-max-skill, MIT) sits in the project root **on purpose: the user put it there so Claude can use it for design work.** It was audited (Python scripts: no network/subprocess/file-write/eval; its CLI only copies a skill folder) and is used **without installing**: `python ui-ux-pro-max-skill/.claude/skills/ui-ux-pro-max/scripts/search.py "<query>" --design-system -p paperRock` (also `--domain ux|style|color|typography|landing`). Never pass `--persist`/`--force` without asking. Installing it globally (copying `.claude/skills/ui-ux-pro-max` to `~/.claude/skills`) was offered but not requested yet. Don't commit that folder to paperRock's repo (it has its own .git).
- The user's own stored preference (in the memory vault): do not install or run unknown third-party tools automatically; show where something comes from and what it can do first.

### Pending decisions for the user
1. Whether to install the design skill globally (reversible: delete the folder).
2. Launch decisions in docs/LAUNCH-PLAN.md §11.6. **Licence is decided: proprietary, All Rights Reserved** (`LICENSE`, `package.json` "UNLICENSED"; user, 2026-11-30). The plan's open-source assumptions (public repo, MIT, SignPath open-source signing, "free and open" copy) no longer hold; revisit them with the user before launch work. Still open: final name "paperRock" (needs trademark/availability check), who/what GitHub account publishes and whether the user's name appears, lead audience (recommended: heavy Claude Code/Cursor users tired of repeating themselves).
3. Whether to build the Skill Checker + provenance feature (docs/LAUNCH-PLAN.md §11.8). The user said it is a *separate conversation* from the launch work.

### Suggested next steps (in the order I would do them)
1. **User to verify the 2026-11-30 work in the rebuilt `target-pkg` exe:** rescan `C:\Prj\agent-skills` opens on ~16 new ("Needs attention"); bulk delete + Undo; "Select all from source…"; Inbox batch approve/reject + Undo; collection table by keyboard.
2. Refresh the installed copy (`npm run package`, user runs the installer) so the Start-menu app matches; check the ⚙ Agent memory checklist finds the bundled `paperrock-mcp.exe`.
3. Launch work (docs/LAUNCH-PLAN.md): draft `site/` (static, GitHub Pages) + rewrite `README.md` with the copy in docs/LAUNCH-PLAN.md §11.4; capture a 60-second demo and screenshots together with the user; repo cleanup (remove personal paths, add LICENSE, `.github/workflows` release build, SHA256 checksums, exclude `ui-ux-pro-max-skill/`).
4. Design pass, done 2026-11-30 (NOT verified by the user in the app): emoji controls replaced with SVG icons (pin, not a star; `merge` for synthesized; the sparkle icon read as a star to the user, so Growth uses `sprout` and Ask uses `messageSquare`: avoid star/sparkle shapes); 24px minimum hit areas (WCAG 2.5.8; 44px is a mobile target, too bulky here); below 768px the sidebar floats over the content (`lib/useNarrow.ts`), split pane hides, paddings shrink; first-run welcome tour (`components/Welcome.tsx`, `lib/welcome.ts`): opens by itself only on a first run with memory not set up, reopen via command palette "Show the welcome tour". **Waiting on the user: font choice.** Options page: https://claude.ai/artifact/Uhwni1SNFuH6H8FdcXaeN4 (recommended IBM Plex Sans + Plex Mono; others: current Segoe UI Variable + Cascadia, Inter + JetBrains Mono, Geist, Source Serif 4 notes + Inter UI). Fonts must be bundled for offline use (e.g. `@fontsource/*` packages: ask before adding).
5. Revisit the Growth analysis rule only after the vault has real lessons (idea: allow single-note *strengths*).
6. Ideas not built: contradiction detection (needs a model), merge-duplicates action, per-client MCP access scopes, macOS/Linux builds in CI, code signing (SignPath Foundation is free for open source), per-project skill sync into a project's `.claude/`.

### Quick commands
- Typecheck `npx tsc -b`; tests `npm test`; Rust tests `cd src-tauri; cargo test --lib` (add `$env:Path += ";$env:USERPROFILE\.cargo\bin"` in a fresh PowerShell); lint `npx oxlint`.
- Live checks against real Ollama (read-only on the vault): `cargo test --lib live_ollama -- --ignored --nocapture`, `cargo test --lib live_embeddings -- --ignored --nocapture`, `PAPERROCK_VAULT=C:/Users/Mac/paperRock-memory PAPERROCK_OLLAMA_MODEL="hf.co/apto-as/Qwen2.5-Coder-14B-Instruct-Q5_K_M-GGUF:Q5_K_M" cargo test --lib live_vault -- --ignored --nocapture`.
- Dev run (rarely used now): `npm run tauri dev` (port 1420; close the window with its X, not the terminal).

---

## Decisions already made (do not re-litigate)

| Topic | Decision |
|---|---|
| Platform | **Tauri 2** (Rust backend, web frontend) |
| AI provider | **Both**: Claude API and local models (Ollama) |
| Source of truth | **Plain `.md` files on disk**. SQLite index (later) is a rebuildable cache only |
| Scale | A few hundred notes |
| Users | Single user, no collaboration |
| Project location | `C:\Prj\paperRock` |

## Detail on demand (not loaded every session; read when the task needs it)
- `docs/MEMORY-MILESTONE.md`: Milestone 7 agent memory (vault layout, MCP tools, trust/share tiers, inbox, growth, health, Claude Code setup). Read before changing `memory.rs`, `growth.rs`, `claude_setup.rs` or the memory UI.
- `docs/LAUNCH-PLAN.md`: public launch plan (positioning, draft site copy, where it lives, pre-publish checklist, parked Skill Checker idea). Read before launch/site/README work.
- `docs/HISTORY.md`: original brief, brainstorm backlog, approved plan, milestones 1-6 notes, early environment gotchas, the 2026-11-11 session. Read for background or when touching old MVP code.
