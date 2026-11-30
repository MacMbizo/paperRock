# paperRock

Local Tauri 2 desktop app for managing markdown files (Notion-like UI, WYSIWYG editing that saves plain `.md`, typed collections for agents/skills, AI summarise/categorise) and a private, git-backed **agent memory vault** that Claude Code and other MCP tools read and write (inbox for approval, privacy tiers, project exports, growth profile).

**Read @PROJECT.md first, starting at the section "RESUME HERE"** (current state, build state, pending decisions, next steps). Background is in `docs/` and is read only when a task needs it: `docs/MEMORY-MILESTONE.md` (agent memory design), `docs/LAUNCH-PLAN.md` (public launch), `docs/HISTORY.md` (original plan, milestones 1-6). Keep PROJECT.md short: it loads every session; move finished session notes to `docs/HISTORY.md`.

Quick rules:
- Dev server uses port **1420** (not 5173; another project uses that). Never kill other projects' processes.
- Add Rust to PATH in a fresh shell: `$env:Path += ";$env:USERPROFILE\.cargo\bin"`.
- Typecheck: `npx tsc -b`. Tests: `npm test` and `cd src-tauri; cargo test --lib`. Lint: `npx oxlint`.
- **Building the exe:** the user must close paperRock first (a running exe locks the file; never kill their window). Build into `src-tauri/target-pkg` with `CARGO_TARGET_DIR` (commands in PROJECT.md). Do **not** launch the app yourself: a leftover instance holds the WebView2 profile and makes the user's launch flash and close.
- Don't write config/JSON with PowerShell `Set-Content -Encoding utf8` (adds a BOM); use the Write/Edit tools. For scripts containing backslashes or mixed quotes, create a script file with the Write tool instead of a shell/Python heredoc.
- Don't say the app works until the user confirms a window appears and basic flows pass.
- Confirm before hard-to-reverse or system-level actions (installs, deleting, killing processes that aren't ours, editing the user's Claude config). The in-app setup flows always preview first.
- `ui-ux-pro-max-skill/` in the project root is a third-party design skill the user added on purpose; use it via its `search.py` (see PROJECT.md), don't commit it, and don't pass `--persist`/`--force` without asking.
- Keep the UI calm and consistent: use the colour tokens in `src/index.css` (`--on-accent`, `--danger`, `--warn`, `.text-on-accent`), SVG icons from `src/components/icons.tsx`, and check contrast >= 4.5:1.
