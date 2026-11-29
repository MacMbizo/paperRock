import MarkdownIt from "markdown-it";
import type { Token } from "markdown-it";
import taskLists from "markdown-it-task-lists";
import { splitFrontmatter } from "./frontmatter";
import { display } from "./schema";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `[[Target|Shown]]` -> `Shown`, `[[Target]]` -> `Target`; code (fenced or inline) is left alone. */
export function stripWikiLinks(md: string): string {
  let inFence = false;
  return md
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      return line
        .split(/(`[^`]*`)/)
        .map((part, i) => (i % 2 ? part : part.replace(/\[\[([^[\]\n]+)\]\]/g, (_, inner: string) => (inner.includes("|") ? inner.split("|").slice(1).join("|") : inner.split("#")[0] || inner).trim())))
        .join("");
    })
    .join("\n");
}

const makeMd = () => new MarkdownIt({ html: false, linkify: true }).use(taskLists, { enabled: false });

export function markdownToHtml(md: string): string {
  return makeMd().render(stripWikiLinks(md));
}

const CSS = `
body{font-family:system-ui,"Segoe UI",Roboto,sans-serif;max-width:46rem;margin:2.5rem auto;padding:0 1rem;line-height:1.65;color:#222}
h1,h2,h3{line-height:1.25}pre{background:#f5f5f4;padding:.8em 1em;border-radius:6px;overflow-x:auto}
code{background:#f0efed;padding:.1em .3em;border-radius:4px}pre code{background:none;padding:0}
blockquote{border-left:3px solid #999;margin-left:0;padding-left:1em;color:#555}
table{border-collapse:collapse}th,td{border:1px solid #ccc;padding:.35em .6em}
.props{font-size:.9em;color:#555;border-bottom:1px solid #ddd;margin-bottom:1.5em}.props dt{float:left;clear:left;width:8em;font-weight:600}
.props dd{margin:0 0 .2em 8em}.task-list-item{list-style:none}.task-list-item input{margin-right:.5em}
@media print{body{margin:0;max-width:none}a{color:inherit;text-decoration:none}}`;

/** A complete standalone HTML page for a note (frontmatter shown as a small properties list). */
export function noteToHtmlDocument(title: string, text: string): string {
  const { data, body } = splitFrontmatter(text);
  const props = Object.entries(data)
    .filter(([, v]) => display(v) !== "")
    .map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(display(v))}</dd>`)
    .join("");
  return `<!doctype html>\n<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${CSS}</style></head><body>${
    props ? `<dl class="props">${props}</dl>` : ""
  }${markdownToHtml(body)}</body></html>`;
}

/** Print standalone HTML through a hidden frame so the system print dialog can "Save as PDF". */
export function printHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

// ---------------------------------------------------------------- Word (.docx)

type Docx = typeof import("docx");
type Inline = InstanceType<Docx["TextRun"]> | InstanceType<Docx["ExternalHyperlink"]>;

interface Style {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
}

function inlineRuns(d: Docx, children: Token[] | null, base: Style = {}): Inline[] {
  const out: Inline[] = [];
  const st: Style = { ...base };
  let link: { href: string; runs: Inline[] } | null = null;
  const push = (r: Inline) => (link ? link.runs.push(r) : out.push(r));
  for (const t of children ?? []) {
    switch (t.type) {
      case "text":
        push(new d.TextRun({ text: t.content, bold: st.bold, italics: st.italics, strike: st.strike }));
        break;
      case "code_inline":
        push(new d.TextRun({ text: t.content, font: "Consolas", shading: { type: d.ShadingType.CLEAR, fill: "EEEEEE" } }));
        break;
      case "softbreak":
        push(new d.TextRun({ text: " " }));
        break;
      case "hardbreak":
        push(new d.TextRun({ break: 1 }));
        break;
      case "strong_open": st.bold = true; break;
      case "strong_close": st.bold = base.bold; break;
      case "em_open": st.italics = true; break;
      case "em_close": st.italics = base.italics; break;
      case "s_open": st.strike = true; break;
      case "s_close": st.strike = base.strike; break;
      case "link_open":
        link = { href: String(t.attrGet("href") ?? ""), runs: [] };
        break;
      case "link_close":
        if (link) {
          const l = link;
          link = null;
          out.push(l.href ? new d.ExternalHyperlink({ link: l.href, children: l.runs.length ? (l.runs as InstanceType<Docx["TextRun"]>[]) : [new d.TextRun({ text: l.href })] }) : (l.runs[0] ?? new d.TextRun("")));
        }
        break;
      case "image":
        push(new d.TextRun({ text: `[image: ${t.content || t.attrGet("src") || ""}]`, italics: true }));
        break;
      default:
        break; // html_inline (task checkboxes are handled by the caller)
    }
  }
  return out;
}

const HEADINGS = (d: Docx) => [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3, d.HeadingLevel.HEADING_4, d.HeadingLevel.HEADING_5, d.HeadingLevel.HEADING_6];

/** Convert markdown to a .docx file (headings, paragraphs, inline styles, links, nested lists, task lists, quotes, code, rules, tables). */
export async function markdownToDocx(md: string): Promise<Uint8Array> {
  const d = await import("docx");
  const tokens = makeMd().parse(stripWikiLinks(md), {});
  const blocks: (InstanceType<Docx["Paragraph"]> | InstanceType<Docx["Table"]>)[] = [];
  const orderedRefs: string[] = [];
  const lists: { ordered: boolean; ref: string }[] = [];
  let quote = 0;
  let i = 0;

  const indentForQuote = (depth: number) => (depth > 0 ? { indent: { left: 540 * depth }, border: { left: { style: d.BorderStyle.SINGLE, size: 12, color: "999999", space: 8 } } } : {});

  /** Paragraph for the inline token at `idx`, with list/quote context. */
  const para = (inline: Token, extra: Record<string, unknown> = {}, prefix = ""): InstanceType<Docx["Paragraph"]> => {
    const runs = inlineRuns(d, inline.children);
    if (prefix) runs.unshift(new d.TextRun({ text: prefix }));
    return new d.Paragraph({ children: runs, ...indentForQuote(quote), ...extra });
  };

  const table = (): InstanceType<Docx["Table"]> => {
    const rows: InstanceType<Docx["TableRow"]>[] = [];
    let cells: InstanceType<Docx["TableCell"]>[] = [];
    let header = false;
    i++; // table_open
    while (i < tokens.length && tokens[i].type !== "table_close") {
      const t = tokens[i];
      if (t.type === "thead_open") header = true;
      else if (t.type === "thead_close") header = false;
      else if (t.type === "tr_open") cells = [];
      else if (t.type === "tr_close") rows.push(new d.TableRow({ children: cells, tableHeader: header }));
      else if (t.type === "th_open" || t.type === "td_open") {
        const inline = tokens[i + 1];
        const runs = inlineRuns(d, inline.children, header ? { bold: true } : {});
        cells.push(new d.TableCell({ children: [new d.Paragraph({ children: runs })] }));
        i += 2; // inline + close
      }
      i++;
    }
    i++; // table_close
    return new d.Table({ rows, width: { size: 100, type: d.WidthType.PERCENTAGE } });
  };

  while (i < tokens.length) {
    const t = tokens[i];
    switch (t.type) {
      case "heading_open": {
        const level = Math.min(6, Math.max(1, Number(t.tag.slice(1)) || 1));
        const inline = tokens[i + 1];
        blocks.push(new d.Paragraph({ heading: HEADINGS(d)[level - 1], children: inlineRuns(d, inline.children) }));
        i += 3;
        break;
      }
      case "paragraph_open": {
        const inline = tokens[i + 1];
        // inside a list item the paragraph is emitted by list_item handling below
        const inList = lists.length > 0;
        if (!inList) blocks.push(para(inline));
        else {
          const cur = lists[lists.length - 1];
          const first = inline.children?.[0];
          const task = first?.type === "html_inline" && /<input[^>]*type="checkbox"/.test(first.content) ? (/checked/.test(first.content) ? "☑ " : "☐ ") : "";
          const level = Math.min(lists.length - 1, 8);
          blocks.push(
            para(inline, cur.ordered ? { numbering: { reference: cur.ref, level } } : task ? { indent: { left: 360 * lists.length } } : { bullet: { level } }, task),
          );
        }
        i += 3;
        break;
      }
      case "bullet_list_open":
        lists.push({ ordered: false, ref: "" });
        i++;
        break;
      case "ordered_list_open": {
        const ref = `ordered-${orderedRefs.length}`;
        orderedRefs.push(ref);
        lists.push({ ordered: true, ref });
        i++;
        break;
      }
      case "bullet_list_close":
      case "ordered_list_close":
        lists.pop();
        i++;
        break;
      case "blockquote_open":
        quote++;
        i++;
        break;
      case "blockquote_close":
        quote--;
        i++;
        break;
      case "fence":
      case "code_block":
        for (const line of t.content.replace(/\n$/, "").split("\n")) {
          blocks.push(new d.Paragraph({ children: [new d.TextRun({ text: line || " ", font: "Consolas" })], shading: { type: d.ShadingType.CLEAR, fill: "F3F3F3" }, ...indentForQuote(quote) }));
        }
        i++;
        break;
      case "hr":
        blocks.push(new d.Paragraph({ border: { bottom: { style: d.BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } }, children: [] }));
        i++;
        break;
      case "table_open":
        blocks.push(table());
        break;
      default:
        i++;
    }
  }

  const numberLevels = Array.from({ length: 9 }, (_, level) => ({ level, format: d.LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: d.AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } } }));

  const doc = new d.Document({
    numbering: { config: orderedRefs.map((reference) => ({ reference, levels: numberLevels })) },
    sections: [{ children: blocks.length ? blocks : [new d.Paragraph("")] }],
  });
  const blob = await d.Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}
