import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

function turndown(): TurndownService {
  const td = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced", emDelimiter: "*", hr: "---" });
  td.use(gfm);
  // images from documents are dropped: embedding them as data URIs would bloat the note
  td.addRule("dropImages", { filter: "img", replacement: () => "" });
  td.remove(["script", "style", "head", "title"]);
  return td;
}

/**
 * Word/HTML tables often have paragraphs inside cells and no header row, which makes GFM tables come out broken.
 * Unwrap the paragraphs and promote the first row to a header. Needs a DOM (always true in the app); no-op otherwise.
 */
export function normalizeTables(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("table").forEach((table) => {
    const rows = Array.from(table.querySelectorAll("tr"));
    if (!rows.length) return;
    rows.forEach((tr) =>
      tr.querySelectorAll("td, th").forEach((cell) => {
        const text = Array.from(cell.querySelectorAll("p")).map((p) => p.innerHTML.trim());
        if (text.length) cell.innerHTML = text.join("<br>");
      }),
    );
    const head = doc.createElement("thead");
    const first = rows[0];
    first.querySelectorAll("td").forEach((td) => {
      const th = doc.createElement("th");
      th.innerHTML = td.innerHTML;
      td.replaceWith(th);
    });
    head.appendChild(first);
    const body = doc.createElement("tbody");
    rows.slice(1).forEach((tr) => body.appendChild(tr));
    table.replaceChildren(head, body);
  });
  return doc.body.innerHTML;
}

/** HTML (fragment or full page) to markdown. */
export function htmlToMarkdown(html: string): string {
  return turndown().turndown(normalizeTables(html)).replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** Title of a full HTML page, if it has one. */
export function htmlTitle(html: string): string | null {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, " ").trim() || null : null;
}

/** Word document bytes to markdown (tables, lists, headings, bold/italic, links; images are dropped). */
export async function docxToMarkdown(bytes: ArrayBuffer): Promise<string> {
  // the browser build is what runs in the app (its input is `arrayBuffer`); using it everywhere keeps tests honest
  const mod = await import("mammoth/mammoth.browser");
  const mammoth = (mod as { default?: typeof mod.default }).default ?? (mod as unknown as typeof mod.default);
  const { value } = await mammoth.convertToHtml({ arrayBuffer: bytes }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) });
  return htmlToMarkdown(value);
}

// eslint-disable-next-line no-control-regex -- control characters are exactly what must be stripped from file names
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f]/g;

/** A safe, readable note name from a file name or title. */
export function noteNameFrom(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const stem = base.replace(/\.[^.]+$/, "").replace(ILLEGAL, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  return stem.slice(0, 80).trim() || "Untitled";
}

/** First free path `dir/name.md`, `dir/name 2.md`, ... compared case-insensitively against `existing`. */
export function uniquePath(dir: string, name: string, existing: string[]): string {
  const taken = new Set(existing.map((p) => p.toLowerCase()));
  const make = (n: number) => `${dir ? dir + "/" : ""}${n === 1 ? name : `${name} ${n}`}.md`;
  let n = 1;
  while (taken.has(make(n).toLowerCase())) n++;
  return make(n);
}

export type ImportKind = "docx" | "html" | "markdown" | "unsupported";

export function importKind(fileName: string): ImportKind {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "docx") return "docx";
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "md" || ext === "markdown" || ext === "txt") return "markdown";
  return "unsupported";
}

/** Convert a file's bytes to `{name, markdown}`. */
export async function convertForImport(fileName: string, bytes: ArrayBuffer): Promise<{ name: string; markdown: string }> {
  const kind = importKind(fileName);
  const text = () => new TextDecoder("utf-8").decode(bytes);
  if (kind === "docx") return { name: noteNameFrom(fileName), markdown: await docxToMarkdown(bytes) };
  if (kind === "html") {
    const html = text();
    return { name: noteNameFrom(htmlTitle(html) ?? fileName), markdown: htmlToMarkdown(html) };
  }
  if (kind === "markdown") return { name: noteNameFrom(fileName), markdown: text() };
  throw new Error(`${fileName}: unsupported file type (use .docx, .html, .md or .txt)`);
}
