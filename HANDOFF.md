# Handoff (2026-12-05)

Start with `PROJECT.md` → "RESUME HERE" (loaded automatically via CLAUDE.md). Note that PROJECT.md was last updated 2026-11-30; since then other sessions shipped v0.2.0 (Obsidian Pro theme, Icon Rail, Toolbox, Engineering Hub; see `CHANGELOG.md` and the untracked `PAPERROCK-NOW.md`). This note covers only where the last chat stopped.

## Done in the last chat (committed locally on `main`, ahead of origin by 4; the user pushes with `! git push`)
- **New app icon, "Obsidian Deep Teal"** (`351fdf4`). The user saved the designs to `docs/inbox/` (`teal_/violet_app_icon_512px.png`, `*_favicon_32px.png`; the `icons.md` page only links to private Google images). Both sets are kept in `design/icons/<teal|violet>/` (`app-512.png`, `favicon-32.png`).
- **Switch script:** `npm run icon -- teal|violet` (`scripts/set-icon.mjs`) regenerates `src-tauri/icons/*` and `public/favicon.png` (index.html now links that PNG; the old Vite `favicon.svg` was removed).
- **Dedicated taskbar icon** (`4c3a91d`): `design/icons/<set>/taskbar.svg` is a hand-drawn simplified mark (no dark tile, brighter facets, fills the frame) used for all ICO frames ≤48px, plus extra 20/30/36/40px frames (user's display is 125%). 32px stays the first ICO frame because Tauri uses the first frame as the window icon. `.icns` is unchanged by design. CHANGELOG has an `[Unreleased]` entry.
- **Installer built** in the default target folder (not target-pkg): `src-tauri/target/release/bundle/nsis/paperRock_0.2.0_x64-setup.exe` (2026-12-05 01:01). The user ran it; `%LOCALAPPDATA%\paperRock\paperrock.exe` (01:00) contains the new icon.

## Open problem: taskbar still shows the old icon
- The user reports "It hasn't changed." Checked: the installed exe and the pinned shortcut (`%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\paperRock.lnk`, icon `,0` → the exe) both resolve to the new teal mark through `SHGetFileInfo`. So it is very likely Explorer's cached taskbar image, not the build.
- Already tried: `SHChangeNotify` (UPDATEITEM on the exe and 3 shortcuts, ASSOCCHANGED) and `ie4uinit -show`. Explorer has been running since 2026-12-03.
- Asked the user to: (1) check again, (2) restart "Windows Explorer" from Task Manager, (3) unpin, open from Start, re-pin, and if still wrong, send a screenshot and say whether it is wrong with paperRock closed, open, or both. **No answer yet.**
- If it is wrong only while the app is open: check the runtime window icon (Tauri sets it from the first ICO frame / `default_window_icon`) and the AppUserModelID. Don't restart Explorer or delete `iconcache_*.db` without the user's OK.

## Still waiting on the user (older)
- Font choice: https://claude.ai/artifact/Uhwni1SNFuH6H8FdcXaeN4 (may be outdated now that the Obsidian Pro theme exists; check before acting).
- Verifying the 2026-11-30 design pass and the features in PROJECT.md step 1.

## Leave alone
Untracked `PAPERROCK-NOW.md`, `icons.md`, `docs/inbox/` are the user's; don't commit them. The four icon PNGs in `docs/inbox/` are copied into `design/icons/` and can go if the user wants.
