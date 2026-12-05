# Changelog

All notable changes to **paperRock** are documented in this file.
Versioning follows [SemVer 2.0.0](https://semver.org/) and `app-packaging-standard` v2.0.0.

## [Unreleased]

### Changed
- New **Obsidian Deep Teal** app icon and favicon. The **Obsidian Violet** set is kept in `design/icons/`; switch with `npm run icon -- violet` (or `teal`) and rebuild.
- Taskbar and title-bar sizes (48px and below) are now scaled down from the main artwork, so they show the same colours as the desktop shortcut (the earlier hand-drawn small mark looked green and flat).

## [0.2.0] - 2026-12-02

Release tier: **T1 (Personal / dev)**. Version bumped from `0.1.0` to `0.2.0` (MINOR) for new screens, a new theme preset, and the `hub_plan` Tauri command.

### Added
- **Obsidian Pro** theme preset (`DEFAULT_THEME` for fresh installs; existing saved preferences preserved) plus unified surface, rail, hairline, tabular numeral, and shimmer skeleton CSS tokens.
- **2-tier Icon Rail + Contextual Sub-Nav** (`Pulse`, `Memory`, `Toolbox`, `AI Context`, quick theme switcher, Settings, collapse) replacing the duplicate 9-tab horizontal navigation in Vault-first mode.
- **AI Context Inspector (`AiContextView`)** with live Rust `hub_plan` Task Router simulator and segmented 2,500-token Session Briefing budget gauge (`memory_briefing`).
- **Vault Pulse (`VaultPulseView`)**, global **Smart Ingest Modal (`SmartIngestModal`)**, and reusable closed-by-default **Slide-Over Inspector Drawer (`InspectorDrawer`)** with `Esc` dismissal and `↑`/`↓` row stepping.
- Bundled proprietary `LICENSE` into the Windows NSIS package resources.

### Changed
- Unified **Toolbox (`ToolboxView`)** into a single 25-items/page paginated table with collapsible Workflow Recipes, automatic `Clear filters`, `⋯` maintenance overflow, and inspector drawers for Toolkits & Playbooks.
- Upgraded **Memory & Inbox (`MemoryPanel`)** with a slim utility strip, live IDE/token status pill, Hero KPI header with a single `+ Add repo / link` split CTA, geometric skeleton loaders, and `J`/`K`/`A`/`R`/`Esc` keyboard Inbox triage.

### Fixed
- Eliminated duplicate navigation chrome and multi-bar filter pile-ups across Memory & Skills Hub views.

### Known gaps (Tier T1)
- **Unsigned binary & installer:** SmartScreen may display *"Windows protected your PC"*; click **More info → Run anyway** (no EV/cloud code-signing certificate configured for T1).
- **Clean-machine Sandbox/VM check:** Not yet run on a separate clean Windows Sandbox image (T1 local install only).
- **Where user data lives:** Memories, skills, toolkits, and backups remain outside the install directory in your configured vault folder (e.g. `paperRock-memory`), untouched on upgrade or uninstall.

## [0.1.0] - 2026-11-30

### Added
- Initial Vault-first AI memory vault, Skills/Agents/Commands bank, Engineering Hub, Workflow Recipes, `hub_smart_ingest`, and bundled `paperrock-mcp` sidecar.
