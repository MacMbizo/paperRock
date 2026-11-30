import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { SemanticSettings } from "./SemanticSettings";
import { OPENAI_PRESETS, PROVIDER_LABEL, activeModel, presetFor, withModel } from "../lib/providers";

const input = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const border = { borderColor: "var(--border)" };
const dim = { color: "var(--fg-dim)" } as const;

/** The AI provider and semantic-search settings. Both views share one set of unsaved edits, so keep this mounted. */
export function AiSettings({ view }: { view: "ai" | "search" }) {
  const [s, setS] = useState<ipc.AiSettings | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsMsg, setModelsMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    ipc.getAiSettings().then(setS).catch((e) => setMsg(friendlyError(e)));
  }, []);

  const provider = s?.provider;
  const url = s ? (s.provider === "ollama" ? s.ollama_url : s.provider === "openai" ? s.openai_url : "") : "";

  // Key status follows the selected provider / host (OpenAI-compatible keys are stored per host).
  useEffect(() => {
    if (!s) return;
    ipc.hasApiKey(s).then(setHasKey).catch(() => setHasKey(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, url]);

  const loadModels = useCallback(async (settings: ipc.AiSettings) => {
    setLoading(true);
    setModelsMsg(null);
    try {
      setModels(await ipc.listModels(settings));
    } catch (e) {
      setModels([]);
      setModelsMsg(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Auto-load the model list whenever the provider/host changes and a key is available (Ollama needs none).
  useEffect(() => {
    if (s && (s.provider === "ollama" || hasKey)) loadModels(s);
    else setModels([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, url, hasKey]);

  if (!s) return null;

  const model = activeModel(s);
  const save = async () => {
    try {
      const hadKey = hasKey;
      const savedKey = key.trim().length > 0;
      await ipc.saveAiSettings(s);
      if (savedKey) {
        await ipc.setApiKey(key, s);
        setKey("");
      }
      const nextHasKey = await ipc.hasApiKey(s);
      setHasKey(nextHasKey);
      if (savedKey && hadKey && nextHasKey && s.provider !== "ollama") {
        void loadModels(s);
      }
      setMsg("Saved.");
    } catch (e) {
      setMsg(friendlyError(e));
    }
  };

  const modelField =
    models.length > 0 ? (
      <select id="ai-model" className={input} style={border} value={model} onChange={(e) => setS(withModel(s, e.target.value))}>
        {!models.includes(model) && <option value={model}>{model} (not in list)</option>}
        {models.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
    ) : (
      <input id="ai-model" className={input} style={border} value={model} onChange={(e) => setS(withModel(s, e.target.value))} placeholder="model id" />
    );

  return (
    <div>
      {view === "ai" && (
      <>
        <h3 className="font-semibold mb-1">AI provider</h3>
        <p className="text-xs mb-3" style={dim}>Used for summaries, tags, and batch organising. Note text is sent to the selected service when you ask for suggestions.</p>

        <label htmlFor="ai-provider" className="text-xs" style={dim}>Provider</label>
        <select id="ai-provider" className={input + " mb-3"} style={border} value={s.provider} onChange={(e) => setS({ ...s, provider: e.target.value as ipc.AiSettings["provider"] })}>
          {(Object.keys(PROVIDER_LABEL) as ipc.AiSettings["provider"][]).map((p) => (
            <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>
          ))}
        </select>

        {s.provider === "openai" && (
          <>
            <label htmlFor="ai-service" className="text-xs" style={dim}>Service</label>
            <select
              id="ai-service"
              className={input + " mb-2"}
              style={border}
              value={presetFor(s.openai_url)}
              onChange={(e) => {
                const p = OPENAI_PRESETS.find((x) => x.label === e.target.value);
                if (p) setS({ ...s, openai_url: p.url });
              }}
            >
              {OPENAI_PRESETS.map((p) => (
                <option key={p.label}>{p.label}</option>
              ))}
              <option>Custom</option>
            </select>
            <label htmlFor="ai-openai-url" className="text-xs" style={dim}>Base URL (any OpenAI-compatible API)</label>
            <input id="ai-openai-url" className={input + " mb-3"} style={border} value={s.openai_url} onChange={(e) => setS({ ...s, openai_url: e.target.value })} />
          </>
        )}

        {s.provider === "ollama" && (
          <>
            <label htmlFor="ai-ollama-url" className="text-xs" style={dim}>Ollama URL</label>
            <input id="ai-ollama-url" className={input + " mb-3"} style={border} value={s.ollama_url} onChange={(e) => setS({ ...s, ollama_url: e.target.value })} />
          </>
        )}

        <div className="flex items-center gap-2">
          <label htmlFor="ai-model" className="text-xs flex-1" style={dim}>
            Model {s.provider === "ollama" ? "(installed in Ollama)" : models.length ? `(${models.length} available)` : ""}
          </label>
          <button className="text-xs underline disabled:opacity-50" disabled={loading || (s.provider !== "ollama" && !hasKey)} onClick={() => loadModels(s)}>
            {loading ? "Loading…" : "Refresh list"}
          </button>
        </div>
        <div className="mb-1">{modelField}</div>
        {modelsMsg && <p className="text-xs mb-2 text-[var(--danger)]">{modelsMsg}</p>}
        {s.provider !== "ollama" && !hasKey && <p className="text-xs mb-2" style={dim}>Save an API key to load the model list.</p>}
        <div className="mb-3" />

        {s.provider !== "ollama" && (
          <>
            <label htmlFor="ai-api-key" className="text-xs" style={dim}>
              API key {hasKey ? "(stored in Windows Credential Manager — leave blank to keep)" : "(not set)"}
            </label>
            <input id="ai-api-key" className={input + " mb-1"} style={border} type="password" placeholder="paste key" value={key} onChange={(e) => setKey(e.target.value)} />
            <p className="text-xs mb-3" style={dim}>
              Keys are kept by the app backend only (one per service).{s.provider === "gemini" && <> You can also set <code>GEMINI_API_KEY</code> in your environment.</>}
            </p>
          </>
        )}
      </>
      )}

      {view === "search" && <SemanticSettings s={s} setS={setS} />}

        <div className="flex items-center gap-2 mt-4">
          <button className="px-3 py-1 rounded text-on-accent text-sm" style={{ background: "var(--accent)" }} onClick={save}>Save</button>
          {s.provider !== "ollama" && hasKey && (
            <button
              className="px-2 py-1 text-sm ml-auto"
              style={{ color: "var(--danger)" }}
              onClick={async () => {
                await ipc.setApiKey("", s);
                setHasKey(await ipc.hasApiKey(s));
                setMsg("Key removed.");
              }}
            >
              Remove key
            </button>
          )}
        </div>
        {msg && <p className="text-xs mt-2" style={dim}>{msg}</p>}
    </div>
  );
}
