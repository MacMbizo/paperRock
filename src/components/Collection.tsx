import { useCallback, useEffect, useMemo, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { joinFrontmatter, splitFrontmatter } from "../lib/frontmatter";
import { coerce, display, problems, parseSchema, stringifySchema, type Field, type Schema } from "../lib/schema";
import { SyncPanel } from "./SyncPanel";
import { askText } from "../lib/dialogs";
import { useStore } from "../store";

interface Row {
  path: string;
  title: string;
  data: Record<string, unknown>;
  body: string;
}

type Sort = { key: string; dir: 1 | -1 } | null;

const dim = { color: "var(--fg-dim)" } as const;

export function Collection({ dir }: { dir: string }) {
  const openNote = useStore((s) => s.openNote);
  const newCollectionNote = useStore((s) => s.newCollectionNote);
  const [schema, setSchema] = useState<Schema | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>(null);
  const [filter, setFilter] = useState("");
  const [view, setView] = useState<"table" | "board">("table");
  const [editing, setEditing] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const sch = parseSchema(await ipc.readNote(`${dir}/_schema.yaml`));
      if (!sch) throw new Error("_schema.yaml is invalid (needs a `fields` list)");
      const files = await ipc.readFolderNotes(dir);
      setSchema(sch);
      setView(sch.view ?? "table");
      setRows(
        files.map((f) => {
          const { data, body } = splitFrontmatter(f.content);
          return { path: f.path, title: f.path.split("/").pop()!.replace(/\.md$/, ""), data, body };
        }),
      );
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, [dir]);

  useEffect(() => {
    let live = true;
    Promise.all([ipc.readNote(`${dir}/_schema.yaml`), ipc.readFolderNotes(dir)])
      .then(([rawSchema, files]) => {
        if (!live) return;
        const sch = parseSchema(rawSchema);
        if (!sch) throw new Error("_schema.yaml is invalid (needs a `fields` list)");
        setErr(null);
        setSchema(sch);
        setView(sch.view ?? "table");
        setRows(
          files.map((f) => {
            const { data, body } = splitFrontmatter(f.content);
            return { path: f.path, title: f.path.split("/").pop()!.replace(/\.md$/, ""), data, body };
          }),
        );
      })
      .catch((e) => live && setErr(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [dir]);

  /** Write one field back to its file (other keys and the body are untouched) and update local state. */
  const setField = async (row: Row, key: string, value: unknown) => {
    const data = { ...row.data, [key]: value };
    try {
      await ipc.writeNote(row.path, joinFrontmatter(data, row.body));
      setRows((rs) => rs.map((r) => (r.path === row.path ? { ...r, data } : r)));
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  const saveView = async (v: "table" | "board") => {
    setView(v);
    if (schema) {
      await ipc.writeNote(`${dir}/_schema.yaml`, stringifySchema({ ...schema, view: v })).catch((e) => setErr(friendlyError(e)));
    }
  };

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let out = rows.filter(
      (r) => !q || r.title.toLowerCase().includes(q) || Object.values(r.data).some((v) => display(v).toLowerCase().includes(q)),
    );
    if (sort) {
      out = [...out].sort((a, b) => {
        const av = sort.key === "_title" ? a.title : display(a.data[sort.key]);
        const bv = sort.key === "_title" ? b.title : display(b.data[sort.key]);
        return av.localeCompare(bv, undefined, { numeric: true }) * sort.dir;
      });
    }
    return out;
  }, [rows, filter, sort]);

  if (err) return <div className="m-6 p-2 rounded text-sm error-box">{err}</div>;
  if (!schema) return <div className="p-6" style={dim}>Loading…</div>;

  const groupField = schema.fields.find((f) => f.key === schema.groupBy && f.type === "select");

  return (
    <div className="px-4 py-5 md:px-8 md:py-8">
      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-2xl font-bold">{schema.name}</h1>
        <span style={dim}>{rows.length} notes</span>
        <div className="flex-1" />
        <input
          className="px-2 py-1 rounded border bg-transparent text-sm outline-none"
          style={{ borderColor: "var(--border)" }}
          placeholder="Filter…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {(["table", "board"] as const).map((v) => (
          <button
            key={v}
            disabled={v === "board" && !groupField}
            title={v === "board" && !groupField ? "Add `groupBy: <select field>` to _schema.yaml" : ""}
            className="px-2 py-1 rounded text-sm disabled:opacity-40"
            style={{ background: view === v ? "var(--bg-hover)" : undefined }}
            onClick={() => saveView(v)}
          >
            {v}
          </button>
        ))}
        {schema.exportKind && (
          <button className="px-2 py-1 rounded text-sm" title="Write these notes to ~/.claude for Claude Code" onClick={() => setSyncing(!syncing)}>
            sync to Claude Code
          </button>
        )}
        <button
          className="px-2 py-1 rounded text-sm"
          onClick={async () => setEditing(await ipc.readNote(`${dir}/_schema.yaml`))}
        >
          schema
        </button>
        <button
          className="px-3 py-1 rounded text-on-accent text-sm"
          style={{ background: "var(--accent)" }}
          onClick={async () => {
            const n = await askText({ title: "New note", message: `In ${schema.name}`, placeholder: "Note name" });
            if (n) newCollectionNote(dir, n, schema);
          }}
        >
          New
        </button>
      </div>

      {syncing && schema.exportKind && (
        <SyncPanel kind={schema.exportKind} notes={rows.map((r) => ({ path: r.path, data: r.data, body: r.body }))} onClose={() => setSyncing(false)} />
      )}

      {editing !== null && (
        <div className="mb-4 rounded border p-3" style={{ borderColor: "var(--border)" }}>
          <textarea
            className="w-full h-64 bg-transparent outline-none font-mono text-sm"
            value={editing}
            spellCheck={false}
            onChange={(e) => setEditing(e.target.value)}
          />
          <div className="flex gap-2 items-center">
            <button
              className="px-3 py-1 rounded text-on-accent text-sm"
              style={{ background: "var(--accent)" }}
              onClick={async () => {
                if (!parseSchema(editing)) return setErr("Schema not saved: it needs a `fields` list.");
                await ipc.writeNote(`${dir}/_schema.yaml`, editing).catch((e) => setErr(friendlyError(e)));
                setEditing(null);
                load();
              }}
            >
              Save schema
            </button>
            <button className="px-2 py-1 text-sm" onClick={() => setEditing(null)}>Cancel</button>
            <span className="text-xs" style={dim}>Field options: type, options, required, default, pattern, maxLength. Collection options: view, groupBy, template.</span>
          </div>
        </div>
      )}

      {view === "board" && groupField ? (
        <Board rows={visible} field={groupField} schema={schema} onOpen={openNote} onMove={(r, v) => setField(r, groupField.key, v)} />
      ) : (
        <Table rows={visible} schema={schema} sort={sort} setSort={setSort} onOpen={openNote} onEdit={setField} />
      )}
    </div>
  );
}

function Table({
  rows,
  schema,
  sort,
  setSort,
  onOpen,
  onEdit,
}: {
  rows: Row[];
  schema: Schema;
  sort: Sort;
  setSort: (s: Sort) => void;
  onOpen: (p: string) => void;
  onEdit: (r: Row, key: string, v: unknown) => void;
}) {
  const columns = [{ key: "_title", label: "Name" }, ...schema.fields.map((f) => ({ key: f.key, label: f.key + (f.required ? " *" : "") }))];
  return (
    <table className="w-full text-sm border-collapse" aria-label="Collection notes">
      <thead>
        <tr className="border-b" style={{ borderColor: "var(--border)" }}>
          {columns.map((c) => (
            <th
              key={c.key}
              className="text-left font-medium px-2 py-1.5 select-none whitespace-nowrap"
              style={dim}
              aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
            >
              <button
                type="button"
                className="font-medium"
                onClick={() => setSort(sort?.key === c.key ? (sort.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}
              >
                {c.label} {sort?.key === c.key ? (sort.dir === 1 ? "↑" : "↓") : ""}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const bad = problems(schema, r.data);
          return (
            <tr key={r.path} className="border-b hover:bg-[var(--bg-hover)]" style={{ borderColor: "var(--border)" }}>
              <td className="px-2 py-1 font-medium">
                <button type="button" className="text-left hover:underline" onClick={() => onOpen(r.path)}>
                  {r.title}
                </button>
              </td>
              {schema.fields.map((f) => (
                <td
                  key={f.key}
                  className="px-2 py-1"
                  style={bad[f.key] ? { boxShadow: "inset 0 0 0 1px #e5484d", borderRadius: 4 } : undefined}
                  title={bad[f.key] ?? ""}
                >
                  <Cell field={f} value={r.data[f.key]} onChange={(v) => onEdit(r, f.key, v)} />
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Cell({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  if (field.type === "checkbox") {
    return <input type="checkbox" aria-label={field.key} checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
  }
  if (field.type === "select") {
    const cur = display(value);
    return (
      <select aria-label={field.key} className="bg-transparent outline-none" value={cur} onChange={(e) => onChange(e.target.value)}>
        {!field.options?.includes(cur) && <option value={cur}>{cur}</option>}
        {field.options?.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  return <TextCell key={display(value)} field={field} value={display(value)} onCommit={(raw) => onChange(coerce(field, raw))} />;
}

/** Local state while typing; commits to disk on blur/Enter so we don't write per keystroke. */
function TextCell({ field, value, onCommit }: { field: Field; value: string; onCommit: (raw: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <input
      aria-label={field.key}
      className="w-full bg-transparent outline-none"
      type={field.type === "date" ? "date" : "text"}
      value={v}
      placeholder={field.type === "tags" ? "a, b" : ""}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function Board({
  rows,
  field,
  schema,
  onOpen,
  onMove,
}: {
  rows: Row[];
  field: Field;
  schema: Schema;
  onOpen: (p: string) => void;
  onMove: (r: Row, v: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const options = field.options ?? [];
  const known = new Set(options);
  const colOf = (r: Row) => (known.has(display(r.data[field.key])) ? display(r.data[field.key]) : "");
  const columns = rows.some((r) => colOf(r) === "") ? [...options, ""] : options;
  return (
    <div className="flex gap-4 items-start overflow-x-auto pb-4">
      {columns.map((col) => {
        const cards = rows.filter((r) => colOf(r) === col);
        return (
          <div
            key={col || "_none"}
            className="w-64 shrink-0 rounded p-2"
            style={{ background: over === col ? "var(--bg-hover)" : "var(--bg-side)" }}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(col);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              setOver(null);
              const r = rows.find((x) => x.path === e.dataTransfer.getData("text/plain"));
              if (r && col && colOf(r) !== col) onMove(r, col);
            }}
          >
            <div className="text-xs font-semibold uppercase px-1 pb-2" style={dim}>
              {col || "No value"} · {cards.length}
            </div>
            {cards.map((r) => (
              <div
                key={r.path}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", r.path)}
                onClick={() => onOpen(r.path)}
                className="rounded border p-2 mb-2 cursor-pointer text-sm"
                style={{ background: "var(--bg)", borderColor: Object.keys(problems(schema, r.data)).length ? "var(--danger)" : "var(--border)" }}
              >
                <div className="font-medium">{r.title}</div>
                <div className="text-xs mt-1" style={dim}>
                  {schema.fields
                    .filter((f) => f.key !== field.key && display(r.data[f.key]))
                    .map((f) => display(r.data[f.key]))
                    .join(" · ")}
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
