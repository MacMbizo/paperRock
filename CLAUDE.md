# paperRock

Local Tauri 2 desktop app for managing markdown files (Notion-like UI, WYSIWYG editing that saves plain `.md`, typed collections for agents/skills, AI summarise/categorise).

**Read @PROJECT.md first**: it holds the full brief, decisions, approved plan, current state, environment gotchas, the unresolved window-not-showing issue, and next steps.

Quick rules:
- Dev server uses port **1420** (not 5173; another project uses that). Never kill other projects' processes.
- Add Rust to PATH in a fresh shell: `$env:Path += ";$env:USERPROFILE\.cargo\bin"`.
- Run: `npm run tauri dev`. Typecheck: `npx tsc -b`. Rust: `cd src-tauri; cargo check`.
- Don't write config/JSON with PowerShell `Set-Content -Encoding utf8` (adds a BOM); use the Write/Edit tools.
- Don't say the app works until the user confirms a window appears and basic flows pass.
