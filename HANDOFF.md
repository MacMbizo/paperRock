# Handoff (2026-12-05)

Start with `PROJECT.md` → "RESUME HERE". PROJECT.md was last updated 2026-11-30; since then v0.2.0 shipped (Obsidian Pro theme, Icon Rail, Toolbox, Engineering Hub; see `CHANGELOG.md` and the untracked `PAPERROCK-NOW.md`).

## Icon work (committed locally on `main`; the user pushes with `! git push`)
- **App icon "Obsidian Deep Teal"**; violet set kept. Both in `design/icons/<teal|violet>/app-512.png` (+ `favicon-32.png`). Switch: `npm run icon -- teal|violet` (`scripts/set-icon.mjs`), regenerates `src-tauri/icons/*` and `public/favicon.png`.
- **Every ICO size comes from `app-512.png`**, including extra 20/30/36/40px frames for 125%/150% scaling. 32px stays the first frame (Tauri uses it as the window icon). A hand-drawn `taskbar.svg` used for ≤48px was removed: the user said it looked green and "as if drawn", not like the desktop shortcut.
- Taskbar cache issue resolved itself (after an Explorer restart the new icon showed).
- **Installer rebuilt** with the scaled-down small sizes: `src-tauri/target/release/bundle/nsis/paperRock_0.2.0_x64-setup.exe`. **Waiting on the user** to run it and confirm the taskbar colours now match. If Windows still shows the green mark, it's the icon cache: unpin, open from Start, re-pin.
- Trade-off to mention if asked: at 24–32px the dark glass gems are faint; only the white pages read clearly. A brighter edge glow at small sizes is the fix if the user wants more legibility, but keep the colours of the main artwork.

## Still waiting on the user (older)
- Font choice: https://claude.ai/artifact/Uhwni1SNFuH6H8FdcXaeN4 (may be outdated now that the Obsidian Pro theme exists; check before acting).
- Verifying the 2026-11-30 design pass and the features in PROJECT.md step 1.

## Leave alone
Untracked `PAPERROCK-NOW.md`, `icons.md`, `docs/inbox/` are the user's; don't commit them.
