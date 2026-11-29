# Contributing to paperRock

Thank you for contributing to **paperRock**!

## Prerequisites

- **Rust**: `1.90+` (2024 edition) with `cargo`
- **Node.js**: `22+` with `npm`
- **Git** CLI on `PATH`
- Windows WebView2 runtime / Tauri v2 desktop build prerequisites (see the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/))

## Local Development

```bash
npm install
npm run tauri dev
```

To run the standalone MCP server binary against a local vault:

```bash
cargo run --manifest-path src-tauri/Cargo.toml --bin paperrock-mcp -- --vault /path/to/paperRock-memory
```

## Verification Before Opening a PR

All pull requests must pass Rust tests, TypeScript checks, frontend unit tests, and linting with **zero warnings and zero errors**:

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib
npx tsc -b
npm test
npm run lint
```

## Privacy & Security Guidelines

- **Never commit secrets, API keys, or personal vault files** into the repository.
- Preserve trust-boundary checks across `memory`, `growth`, `skills_engine`, and `mcp`: `local-only` and `never` memories must never leak to non-local clients or cloud providers.
- External IDE config writers (`claude_setup.rs`, `ide_setup.rs`) must create `.paperrock-backup` backups before modifying existing configs, write atomically, and never alter malformed config files.
- Keep unit tests isolated under `std::env::temp_dir()` and clean up temporary fixtures.
