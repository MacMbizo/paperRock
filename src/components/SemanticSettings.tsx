import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import { listen } from "@tauri-apps/api/event";
import * as ipc from "../lib/ipc";
import { EMBED_PROVIDER_LABEL, defaultEmbedModel, sortEmbeddingModels, statusText } from "../lib/semantic";
import { useStore } from "../store";

const input = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const border = { borderColor: "var(--border)" };
const dim = { color: "var(--fg-dim)" } as const;

/** Embedding provider/model for "meaning" search, plus building the index. Edits the dialog's shared settings. */
export function SemanticSettings({ s, setS }: { s: ipc.AiSettings; setS: (s: ipc.AiSettings) => void }) {
  const workspace = useStore((st) => st.workspace);
  const [status, setStatus] = useState<ipc.SemanticStatus | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadStatus = useCallback(() => {
    if (workspace) ipc.semanticStatus().then(setStatus).catch(() => setStatus(null));
  }, [workspace]);

  useEffect(loadStatus, [loadStatus]);

  // Model choices come from the chosen embedding service (needs a stored key for OpenAI-compatible ones).
  const provider = s.embed_provider;
  const url = provider === "ollama" ? s.ollama_url : provider === "openai" ? s.openai_url : "";
  useEffect(() => {
    let live = true;
    ipc
      .listModels({ ...s, provider })
      .then((m) => live && setModels(sortEmbeddingModels(m)))
      .catch(() => live && setModels([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, url]);

  useEffect(() => {
    const un = listen<{ done: number; total: number }>("semantic-progress", (e) => setProgress([e.payload.done, e.payload.total]));
    return () => {
      un.then((f) => f());
    };
  }, []);

  const build = async () => {
    setBusy(true);
    setMsg(null);
    setProgress(null);
    try {
      await ipc.saveAiSettings(s); // the backend reads saved settings
      const r = await ipc.semanticReindex();
      setMsg(`Indexed ${r.embedded} note(s)${r.removed ? `, dropped ${r.removed} deleted` : ""}.`);
    } catch (e) {
      setMsg(friendlyError(e));
    } finally {
      setBusy(false);
      setProgress(null);
      loadStatus();
    }
  };

  return (
    <div>
      <h3 className="font-semibold mb-1">Search by meaning</h3>
      <p className="text-xs mb-2" style={dim}>
        Find notes by meaning (Ctrl+K → “meaning”). Claude has no embeddings API, so this uses Ollama, Google Gemini, or an OpenAI-compatible service. The index is a cache stored outside your notes.
      </p>
      <label htmlFor="embed-provider" className="text-xs" style={dim}>Embedding provider</label>
      <select
        id="embed-provider"
        className={input + " mb-2"}
        style={border}
        value={s.embed_provider}
        onChange={(e) => {
          const p = e.target.value as ipc.AiSettings["embed_provider"];
          setS({ ...s, embed_provider: p, embed_model: defaultEmbedModel(p) });
        }}
      >
        {(Object.keys(EMBED_PROVIDER_LABEL) as ipc.AiSettings["embed_provider"][]).map((p) => (
          <option key={p} value={p}>{EMBED_PROVIDER_LABEL[p]}</option>
        ))}
      </select>
      {s.embed_provider === "openai" && <p className="text-xs mb-2" style={dim}>Uses the base URL and API key chosen above ({s.openai_url}).</p>}
      {s.embed_provider === "gemini" && <p className="text-xs mb-2" style={dim}>Uses the Google Gemini API key configured under AI provider.</p>}
      <label htmlFor="embed-model" className="text-xs" style={dim}>Embedding model {s.embed_provider === "ollama" ? "(e.g. run `ollama pull nomic-embed-text`)" : ""}</label>
      <input id="embed-model" className={input + " mb-2"} style={border} list="embed-models" value={s.embed_model} onChange={(e) => setS({ ...s, embed_model: e.target.value })} />
      <datalist id="embed-models">{models.map((m) => <option key={m} value={m} />)}</datalist>

      {workspace ? (
        <>
          <div className="flex items-center gap-2">
            <button className="px-3 py-1 rounded border text-sm disabled:opacity-50" style={border} disabled={busy} onClick={build}>
              {busy ? (progress ? `Indexing… ${progress[0]}/${progress[1]}` : "Indexing…") : "Build / update index"}
            </button>
            {status && <span className="text-xs" style={dim}>{statusText(status)}</span>}
          </div>
          {msg && <p className="text-xs mt-1 text-[var(--danger)]" style={msg.startsWith("Indexed") ? dim : undefined}>{msg}</p>}
        </>
      ) : (
        <p className="text-xs" style={dim}>Open a folder to build its index.</p>
      )}
    </div>
  );
}
