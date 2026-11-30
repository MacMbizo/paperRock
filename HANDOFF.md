# Handoff (2026-11-30, afternoon)

Start with `PROJECT.md` → "RESUME HERE" (loaded automatically via CLAUDE.md). This note covers only where the last chat stopped.

## Done in the last chat (committed locally; `git push` was blocked by the permission classifier, so the user pushes)
- Licence decided: proprietary, All Rights Reserved (LICENSE already in repo). Launch plan's open-source assumptions need revisiting.
- Design pass: SVG icons instead of emoji/star/sparkle shapes, 24px hit areas, narrow-window layout (<768px), first-run welcome tour. Details in PROJECT.md "Suggested next steps" 4.
- Exe rebuilt 2026-11-30 12:16 in `src-tauri/target-pkg/release/`; ~230 MB of old `.exe.old*` copies deleted.

## Waiting on the user
- Pick a font: https://claude.ai/artifact/Uhwni1SNFuH6H8FdcXaeN4 (recommended IBM Plex). Then bundle it (ask before adding npm font packages) and set `--font-sans` / `--font-mono` in `src/index.css`.
- Try the rebuilt exe: icons (pin, sprout for Growth), narrow window (drag the window below ~768px wide), welcome tour (Ctrl+Shift+P → "Show the welcome tour"), plus the untested earlier features listed in PROJECT.md step 1.

## Not verified
Nothing from 2026-11-30 has been tried in the running app; tests (frontend 164, Rust 148), typecheck and lint pass.
