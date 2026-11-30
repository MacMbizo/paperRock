import { useEffect, useState, type ReactNode } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { PROVIDER_LABEL, activeModel } from "../lib/providers";
import { useStore } from "../store";
import { Icon } from "./icons";

interface Turn {
  id: number;
  question: string;
  answer: string;
  citations: string[];
}

const STARTERS = [
  "What are the main open decisions across my notes?",
  "Summarize key architectural guidelines here.",
  "What unfinished tasks or blockers are mentioned?",
];

function renderAnswerWithLinks(text: string, onLink: (target: string) => void): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /\[\[([^[\]\n]+)\]\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const inner = m[1];
    const [rawTarget, rawLabel] = inner.split("|");
    const target = rawTarget.trim();
    const label = (rawLabel ?? target).trim();
    parts.push(
      <button
        key={k++}
        type="button"
        className="underline font-medium"
        style={{ color: "var(--accent)" }}
        onClick={() => onLink(target)}
      >
        {label}
      </button>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Grounded workspace Q&A powered by semantic search (or keyword fallback). */
export function AskNotes({ onClose }: { onClose: () => void }) {
  const current = useStore((s) => s.current);
  const openNote = useStore((s) => s.openNote);
  const openLink = useStore((s) => s.openLink);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [providerHint, setProviderHint] = useState("");

  useEffect(() => {
    let live = true;
    ipc
      .getAiSettings()
      .then((s) => {
        if (live) setProviderHint(`${PROVIDER_LABEL[s.provider]} · ${activeModel(s)}`);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const ask = async (raw: string) => {
    const q = raw.trim();
    if (!q || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await ipc.aiAskNotes(q);
      setTurns((prev) => [...prev, { id: Date.now(), question: q, answer: res.answer, citations: res.citations }]);
      setQuestion("");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 md:px-8 md:py-8">
      <div className="flex flex-wrap items-center gap-3 mb-4 pb-3 border-b" style={{ borderColor: "var(--border)" }}>
        <div>
          <h1 className="text-2xl font-bold">Ask your notes</h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--fg-dim)" }}>
            Grounded answers from semantic search (or keyword fallback) with clickable note citations.
            {providerHint ? ` · ${providerHint}` : ""}
          </p>
        </div>
        <div className="flex-1" />
        {current && (
          <button
            type="button"
            className="px-3 py-1 rounded border text-sm"
            style={{ borderColor: "var(--border)" }}
            onClick={onClose}
          >
            Back to note
          </button>
        )}
      </div>

      <form
        className="flex gap-2 mb-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <input
          autoFocus
          value={question}
          disabled={busy}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question across your workspace notes…"
          className="flex-1 px-3 py-2 rounded-lg border bg-transparent outline-none text-sm"
          style={{ borderColor: "var(--border)" }}
        />
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="px-4 py-2 rounded-lg text-on-accent text-sm disabled:opacity-50 inline-flex items-center gap-1.5"
          style={{ background: "var(--accent)" }}
        >
          <Icon name="messageSquare" size={14} />
          {busy ? "Searching…" : "Ask"}
        </button>
      </form>

      {err && <div role="alert" className="mb-4 p-2.5 rounded text-sm error-box">{err}</div>}

      {turns.length === 0 && !busy && (
        <div className="mt-6">
          <div className="text-xs mb-2" style={{ color: "var(--fg-dim)" }}>Try asking</div>
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((s) => (
              <button
                key={s}
                type="button"
                className="px-3 py-1.5 rounded-lg border text-xs hover:bg-[var(--bg-hover)] text-left"
                style={{ borderColor: "var(--border)" }}
                onClick={() => {
                  setQuestion(s);
                  void ask(s);
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {turns.map((t) => (
          <div key={t.id} className="rounded-lg border p-4" style={{ borderColor: "var(--border)", background: "var(--bg-side)" }}>
            <div className="font-medium text-sm mb-2">{t.question}</div>
            <div className="text-sm whitespace-pre-wrap leading-relaxed">
              {renderAnswerWithLinks(t.answer, (target) => void openLink(target))}
            </div>
            {t.citations.length > 0 && (
              <div className="mt-3 pt-2.5 border-t flex flex-wrap items-center gap-1.5" style={{ borderColor: "var(--border)" }}>
                <span className="text-[11px] uppercase tracking-wide mr-1" style={{ color: "var(--fg-dim)" }}>Sources</span>
                {t.citations.map((path) => (
                  <button
                    key={path}
                    type="button"
                    className="px-2 py-0.5 rounded text-xs hover:underline"
                    style={{ background: "var(--bg-hover)", color: "var(--accent)" }}
                    onClick={() => void openNote(path)}
                  >
                    {path.replace(/\.md$/i, "")}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
