// Prepares the MCP server as a Tauri sidecar so the installer ships it next to the app.
//
// Tauri's build.rs requires the sidecar file `src-tauri/binaries/paperrock-mcp-<target-triple>[.exe]` to exist
// before ANY cargo build of this package (even tests). So:
//   --stub   only create an empty placeholder if the file is missing (used for dev / plain builds)
//   (none)   create the placeholder if needed, build the real binary, and copy it over the placeholder
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tauriDir = join(root, "src-tauri");
const exe = process.platform === "win32" ? ".exe" : "";

const rustc = spawnSync("rustc", ["-vV"], { encoding: "utf8" });
const triple = /host: (\S+)/.exec(rustc.stdout ?? "")?.[1];
if (!triple) {
  console.error("Could not determine the Rust target triple (is rustc on PATH?).");
  process.exit(1);
}

const dest = join(tauriDir, "binaries", `paperrock-mcp-${triple}${exe}`);
mkdirSync(dirname(dest), { recursive: true });
if (!existsSync(dest)) writeFileSync(dest, "");

if (process.argv.includes("--stub")) process.exit(0);

const build = spawnSync("cargo", ["build", "--release", "--bin", "paperrock-mcp"], { cwd: tauriDir, stdio: "inherit" });
if (build.status !== 0) process.exit(build.status ?? 1);

// honour a custom CARGO_TARGET_DIR (e.g. to package while the app is running from the default folder)
const targetDir = process.env.CARGO_TARGET_DIR ?? join(tauriDir, "target");
copyFileSync(join(targetDir, "release", `paperrock-mcp${exe}`), dest);
console.log(`MCP sidecar ready: ${dest}`);
