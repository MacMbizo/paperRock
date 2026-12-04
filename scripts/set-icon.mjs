// Switch the app icon and favicon: `npm run icon -- teal` or `npm run icon -- violet`.
// Each set lives in design/icons/<name>/: app-512.png is the full icon (64px and up), and taskbar.svg is a
// bolder mark without the dark tile for the taskbar and title bar (48px and below).
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

/** Read an .ico into [{ size, data }]. */
function readIco(path) {
  const b = readFileSync(path);
  return Array.from({ length: b.readUInt16LE(4) }, (_, i) => {
    const e = 6 + i * 16;
    const start = b.readUInt32LE(e + 12);
    return { size: b[e] || 256, data: b.subarray(start, start + b.readUInt32LE(e + 8)) };
  });
}

function writeIco(path, frames) {
  const head = Buffer.alloc(6 + frames.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    head[e] = head[e + 1] = size % 256; // 0 means 256
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  writeFileSync(path, Buffer.concat([head, ...frames.map((f) => f.data)]));
}

const out = mkdtempSync(join(tmpdir(), "paperrock-icon-"));
try {
  const cli = join(root, "node_modules/@tauri-apps/cli/tauri.js");
  const generate = (source, dir, ...args) =>
    execFileSync(process.execPath, [cli, "icon", join(root, "design/icons", name, source), "-o", dir, ...args], { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
  const small = join(out, "small");
  const extra = [20, 30, 36, 40]; // exact taskbar/title-bar sizes at 125% and 150% scaling
  generate("app-512.png", out);
  generate("taskbar.svg", small);
  generate("taskbar.svg", small, "-p", extra.join(","));

  // 32px stays first: Tauri uses the first frame as the window icon.
  const frames = [
    ...readIco(join(small, "icon.ico")).filter((f) => f.size <= 48),
    ...extra.map((size) => ({ size, data: readFileSync(join(small, `${size}x${size}.png`)) })),
    ...readIco(join(out, "icon.ico")).filter((f) => f.size > 48),
  ].sort((x, y) => (y.size === 32) - (x.size === 32) || x.size - y.size);
  writeIco(join(out, "icon.ico"), frames);
  copyFileSync(join(small, "32x32.png"), join(out, "32x32.png"));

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
