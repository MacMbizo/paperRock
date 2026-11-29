import { useState } from "react";
import { useStore } from "../store";
import { Icon } from "./icons";

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** Interactive pill editor for string-array frontmatter fields (such as `tags`). */
function TagPillsEditor({ values, onChange }: { values: string[]; onChange: (next: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const commit = (raw: string) => {
    const clean = raw.trim().replace(/^,+|,+$/g, "").trim();
    if (!clean) return;
    if (!values.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      onChange([...values, clean]);
    }
    setDraft("");
  };

  return (
    <div className="flex-1 flex flex-wrap items-center gap-1.5">
      {values.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs"
          style={{ background: "var(--bg-hover)" }}
        >
          <span>{tag}</span>
          <button
            type="button"
            className="opacity-60 hover:opacity-100"
            aria-label={`Remove ${tag}`}
            onClick={() => onChange(values.filter((x) => x !== tag))}
          >
            <Icon name="x" size={11} />
          </button>
        </span>
      ))}
      <input
        className="min-w-[8rem] flex-1 bg-transparent outline-none text-sm"
        value={draft}
        placeholder="add tag (Enter)"
        onChange={(e) => {
          const val = e.target.value;
          if (val.endsWith(",")) commit(val);
          else setDraft(val);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft.trim()) {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Backspace" && !draft && values.length > 0) {
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={() => {
          if (draft.trim()) commit(draft);
        }}
      />
    </div>
  );
}

/** Frontmatter editor: shows a quiet chip strip when collapsed, or editable fields when expanded. */
export function Properties({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  const data = useStore((s) => s.data);
  const setData = useStore((s) => s.setData);
  const [newKey, setNewKey] = useState("");

  const entries = Object.entries(data);
  const update = (k: string, v: unknown) => setData({ ...data, [k]: v });
  const remove = (k: string) => {
    const { [k]: _omit, ...rest } = data;
    setData(rest);
  };

  if (!expanded) {
    if (entries.length === 0) return null;
    return (
      <button
        type="button"
        onClick={onToggle}
        className="group w-full mb-5 flex flex-wrap items-center gap-1.5 text-left text-xs py-1.5 px-2.5 rounded border hover:bg-[var(--bg-hover)]"
        style={{ borderColor: "var(--border)", color: "var(--fg-dim)" }}
        title="Edit properties"
      >
        <Icon name="tag" size={12} />
        {entries.map(([k, v]) =>
          isStringArray(v) ? (
            v.map((item) => (
              <span key={`${k}:${item}`} className="px-2 py-0.5 rounded-full" style={{ background: "var(--bg-hover)", color: "var(--fg)" }}>
                #{item}
              </span>
            ))
          ) : typeof v === "object" && v !== null ? (
            <span key={k} className="px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)" }}>{k}</span>
          ) : (
            <span key={k} className="px-1.5 py-0.5 rounded truncate max-w-[14rem]" style={{ background: "var(--bg-hover)" }}>
              {k}: <span style={{ color: "var(--fg)" }}>{v == null ? "" : String(v)}</span>
            </span>
          ),
        )}
        <span className="ml-auto opacity-0 group-hover:opacity-100">Edit</span>
      </button>
    );
  }

  return (
    <div className="mb-5 rounded border px-3 py-2.5 text-sm" style={{ borderColor: "var(--border)", background: "var(--bg-side)" }}>
      <div className="flex items-center justify-between mb-2 text-xs" style={{ color: "var(--fg-dim)" }}>
        <span className="font-medium uppercase tracking-wide text-[11px]">Properties</span>
        <button type="button" className="inline-flex items-center gap-1 hover:underline" onClick={onToggle}>
          <Icon name="chevronUp" size={12} />
          Collapse
        </button>
      </div>
      {entries.map(([k, v]) => (
        <div key={k} className="flex items-start gap-3 py-1 group">
          <div className="w-28 shrink-0 pt-0.5 text-xs" style={{ color: "var(--fg-dim)" }}>{k}</div>
          {isStringArray(v) ? (
            <TagPillsEditor values={v} onChange={(next) => update(k, next)} />
          ) : typeof v === "object" && v !== null ? (
            <span className="text-xs pt-0.5" style={{ color: "var(--fg-dim)" }}>(complex value — edit in file)</span>
          ) : (
            <input
              className="flex-1 bg-transparent outline-none"
              value={v == null ? "" : String(v)}
              onChange={(e) => update(k, e.target.value)}
            />
          )}
          <button
            type="button"
            className="row-actions p-1"
            style={{ color: "var(--fg-dim)" }}
            onClick={() => remove(k)}
            title="Remove property"
            aria-label={`Remove property ${k}`}
          >
            <Icon name="x" size={13} />
          </button>
        </div>
      ))}
      <input
        className="mt-1.5 w-full bg-transparent outline-none text-xs"
        style={{ color: "var(--fg-dim)" }}
        placeholder="+ Add property (Enter)"
        value={newKey}
        onChange={(e) => setNewKey(e.target.value)}
        onKeyDown={(e) => {
          const k = newKey.trim();
          if (e.key === "Enter" && k && !(k in data)) {
            update(k, k === "tags" ? [] : "");
            setNewKey("");
          }
        }}
      />
    </div>
  );
}
