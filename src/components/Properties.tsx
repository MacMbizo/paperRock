import { useState } from "react";
import { useStore } from "../store";
import { Icon } from "./icons";

/** Frontmatter editor: shows scalar fields and tag lists; other values are kept untouched. */
export function Properties() {
  const data = useStore((s) => s.data);
  const setData = useStore((s) => s.setData);
  const [newKey, setNewKey] = useState("");

  const entries = Object.entries(data);

  const update = (k: string, v: unknown) => setData({ ...data, [k]: v });
  const remove = (k: string) => {
    const { [k]: _omit, ...rest } = data;
    setData(rest);
  };

  return (
    <div className="mb-6 text-sm border-b pb-3" style={{ borderColor: "var(--border)" }}>
      {entries.map(([k, v]) => (
        <div key={k} className="flex items-center gap-3 py-0.5 group">
          <div className="w-28 shrink-0" style={{ color: "var(--fg-dim)" }}>{k}</div>
          {Array.isArray(v) && v.every((x) => typeof x === "string") ? (
            <input
              className="flex-1 bg-transparent outline-none"
              value={(v as string[]).join(", ")}
              placeholder="comma, separated"
              onChange={(e) => update(k, e.target.value.split(",").map((s) => s.trimStart()).filter((s, i, a) => s || i < a.length - 1))}
            />
          ) : typeof v === "object" && v !== null ? (
            <span style={{ color: "var(--fg-dim)" }}>(complex value — edit in file)</span>
          ) : (
            <input
              className="flex-1 bg-transparent outline-none"
              value={v == null ? "" : String(v)}
              onChange={(e) => update(k, e.target.value)}
            />
          )}
          <button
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
        className="mt-1 bg-transparent outline-none"
        style={{ color: "var(--fg-dim)" }}
        placeholder="+ Add property (Enter)"
        value={newKey}
        onChange={(e) => setNewKey(e.target.value)}
        onKeyDown={(e) => {
          const k = newKey.trim();
          if (e.key === "Enter" && k && !(k in data)) {
            update(k, "");
            setNewKey("");
          }
        }}
      />
    </div>
  );
}
