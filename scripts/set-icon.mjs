// Switch the app icon and favicon: `npm run icon -- teal` or `npm run icon -- violet`.
// Each set lives in design/icons/<name>/app-512.png; every size is generated from that file.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sets = readdirSync(join(root, "design/icons"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const name = process.argv[2];
if (!sets.includes(name)) {
  console.error(`Usage: npm run icon -- <${sets.join("|")}>`);
  process.exit(1);
}

const out = mkdtempSync(join(tmpdir(), "paperrock-icon-"));
try {
  const cli = join(root, "node_modules/@tauri-apps/cli/tauri.js");
  execFileSync(process.execPath, [cli, "icon", join(root, "design/icons", name, "app-512.png"), "-o", out], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  // Only refresh the files the project already uses; the CLI also writes Android and iOS sets.
  const dest = join(root, "src-tauri/icons");
  for (const file of readdirSync(dest)) {
    if (!existsSync(join(out, file))) throw new Error(`tauri icon did not produce ${file}`);
    copyFileSync(join(out, file), join(dest, file));
  }
  copyFileSync(join(out, "128x128.png"), join(root, "public/favicon.png"));
} finally {
  rmSync(out, { recursive: true, force: true });
}
console.log(`Icon set to ${name}. Rebuild the app to see it.`);
