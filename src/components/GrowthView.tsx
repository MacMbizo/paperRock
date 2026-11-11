import { useEffect, useState, type ReactNode } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { analysisDate, analysisMessage, growthGroups } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;

/** The private growth profile: strengths, watch-outs and areas to grow, proposed from your saved memories on request. */
export function GrowthView({ saved, inbox, renderCard, onChanged }: {
  saved: ipc.Memory[];
  inbox: number;
  renderCard: (m: ipc.Memory) => ReactNode;
  onChanged: () => void;
}) {
  const [info, setInfo] = useState<ipc.GrowthInfo | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadInfo = () => ipc.memoryGrowthInfo().then(setInfo).catch((e) => setErr(friendlyError(e)));

  useEffect(() => {
    // initial fetch from the backend
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadInfo();
    ipc
      .getAiSettings()
      .then((s) => ipc.listModels({ ...s, provider: "ollama" }))
      .then(setModels)
      .catch(() => setModels([])); // Ollama not running: the picker just stays empty
  }, []);

  const run = async () => {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const r = await ipc.memoryAnalyse();
      setMsg(analysisMessage(r));
      onChanged();
      void loadInfo();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const entries = saved.filter((m) => m.mtype === "growth");
  const groups = growthGroups(entries);

  return (
    <>
      <p className="text-xs mb-3" style={dim}>
        A private view of your strengths and watch-outs, drawn from the lessons, corrections and preferences you've saved. Entries need at least two notes behind them, are proposed to your Inbox for approval, and stay on this machine.
      </p>

      <div className="rounded border p-3 mb-3 text-sm" style={border}>
        {info && (
          <div className="text-xs mb-2" style={dim}>
            Runs {info.local ? <strong>on this machine</strong> : <strong>with your cloud provider</strong>} using <strong>{info.model}</strong>. Last analysis: {analysisDate(info.last_analysis)}.
          </div>
        )}
        {info && !info.allow_cloud && (
          <label className="flex items-center gap-2 text-xs mb-2">
            Model for analysis
            <select
              className="bg-transparent border rounded px-1 flex-1 min-w-0"
              style={border}
              value={info.model}
              onChange={async (e) => { await ipc.memorySetAnalysisModel(e.target.value); void loadInfo(); }}
            >
              {[...new Set([info.model, ...models])].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
        )}
        {info && !info.allow_cloud && <p className="text-xs mb-2" style={dim}>Bigger local models (about 7B and up) find much better patterns than tiny ones.</p>}
        {info && (
          <label className="flex items-start gap-2 text-xs mb-3">
            <input type="checkbox" className="mt-0.5" checked={info.allow_cloud} onChange={async (e) => { await ipc.memorySetAllowCloud(e.target.checked); void loadInfo(); }} />
            <span>Allow my configured cloud provider instead of local Ollama. Only notes marked shareable are sent; personal and local-only notes never are.</span>
          </label>
        )}
        <div className="flex items-center gap-3">
          <button className="px-3 py-1 rounded text-on-accent text-sm disabled:opacity-50" style={{ background: "var(--accent)" }} disabled={busy} onClick={run}>
            {busy ? "Analysing…" : "Analyse my memories"}
          </button>
          {busy && <span className="text-xs" style={dim}>This can take a minute on a local model.</span>}
          {!busy && inbox > 0 && <span className="text-xs" style={dim}>{inbox} proposal{inbox === 1 ? "" : "s"} in your Inbox</span>}
        </div>
        {err && <div className="mt-2 p-2 rounded text-xs error-box">{err}</div>}
        {msg && <p className="text-xs mt-2">{msg}</p>}
      </div>

      {entries.length === 0 && <p className="text-sm" style={dim}>Nothing in your growth profile yet. Run an analysis, then approve what looks right in the Inbox.</p>}
      {groups.map((g) => (
        <div key={g.label} className="mb-3">
          <h3 className="text-xs font-semibold uppercase mb-1" style={dim}>{g.label}</h3>
          {g.items.map((m) => renderCard(m))}
        </div>
      ))}
      {entries.length > 0 && <p className="text-xs" style={dim}>Monthly review: open each entry, then use <em>Still true</em> if it still applies, edit it if it has changed, or <em>Forget</em> it once you've outgrown it.</p>}
    </>
  );
}
