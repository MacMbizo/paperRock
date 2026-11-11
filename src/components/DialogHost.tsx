import { useEffect, useRef, useState } from "react";
import { settle, subscribe, type DialogRequest } from "../lib/dialogs";

let nextId = 1;
const ids = new WeakMap<DialogRequest, number>();
const idOf = (r: DialogRequest) => ids.get(r) ?? (ids.set(r, nextId), nextId++);

/** One modal for the request at the front of the queue. Keyed by request, so its field starts fresh each time. */
function Modal({ req }: { req: DialogRequest }) {
  const [text, setText] = useState(req.kind === "text" ? (req.initial ?? "") : "");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        settle(req, req.kind === "text" ? null : false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [req]);

  const cancel = () => settle(req, req.kind === "text" ? null : false);

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center pt-32" style={{ background: "rgba(0,0,0,0.4)" }} onMouseDown={cancel}>
      <form
        role="dialog"
        aria-label={req.title}
        className="w-[26rem] rounded-lg border p-4 shadow-2xl"
        style={{ background: "var(--bg)", borderColor: "var(--border)" }}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          settle(req, req.kind === "text" ? text : true);
        }}
      >
        <h2 className="font-semibold mb-1">{req.title}</h2>
        {req.message && <p className="text-sm mb-3" style={{ color: "var(--fg-dim)" }}>{req.message}</p>}
        {req.kind === "text" && (
          <input
            ref={input}
            autoFocus
            className="w-full px-2 py-1.5 rounded border bg-transparent outline-none mb-3"
            style={{ borderColor: "var(--border)" }}
            value={text}
            placeholder={req.placeholder}
            onChange={(e) => setText(e.target.value)}
          />
        )}
        <div className="flex justify-end gap-2 mt-2">
          <button type="button" className="px-3 py-1 rounded" onClick={cancel}>Cancel</button>
          <button
            type="submit"
            autoFocus={req.kind === "confirm"}
            className="px-3 py-1 rounded text-on-accent"
            style={{ background: req.kind === "confirm" && req.danger ? "var(--danger)" : "var(--accent)" }}
          >
            {req.confirmLabel ?? (req.kind === "confirm" ? "OK" : "Create")}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Renders the dialog queue one request at a time. Mount once at the app root. */
export function DialogHost() {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  useEffect(() => subscribe(setQueue), []);
  const req = queue[0];
  return req ? <Modal key={idOf(req)} req={req} /> : null;
}
