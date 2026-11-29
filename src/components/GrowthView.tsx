import { useEffect, useState, type ReactNode } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { friendlyError } from "../lib/errors";
import { markdownToDocx, noteToHtmlDocument, printHtml } from "../lib/export";
import {
  NUDGE_OPTIONS,
  buildGrowthReport,
  defaultCueForGrowth,
  growthKind,
  growthStatus,
  isFocusDue,
  nudgeBadge,
  parseArtifactLink,
  parseGlobs,
  parseGrowthBody,
  partitionGrowthEntries,
  resolveEvidence,
  type EvidenceRef,
  type NudgeMode,
} from "../lib/growth";
import * as ipc from "../lib/ipc";
import { TYPE_LABELS, analysisDate, analysisMessage } from "../lib/memory";
import { PROVIDER_LABEL } from "../lib/providers";
import { useStore } from "../store";
import { GrowthDraftPanel } from "./GrowthDraftPanel";
import { Icon } from "./icons";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-xs";
const btn = "px-2 py-1 rounded border text-xs disabled:opacity-50";

type Drawer = { slug: string; mode: "promote" | "artifact" | "cue" };

function CueEditor({ m, onSaved, onCancel }: { m: ipc.Memory; onSaved: (text: string) => void; onCancel: () => void }) {
  const [nudge, setNudge] = useState<NudgeMode>(() => (m.nudge as NudgeMode) || "");
  const [cue, setCue] = useState(m.cue);
  const [trigger, setTrigger] = useState(m.trigger);
  const [globs, setGlobs] = useState(() => m.file_globs.join(", "));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const changeMode = (next: NudgeMode) => {
    setNudge(next);
    if (next && !cue.trim()) setCue(defaultCueForGrowth(m, next));
  };

  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      await ipc.memorySetCue(m.slug, nudge, cue, trigger, parseGlobs(globs));
      onSaved(nudge ? `Updated ambient cue for "${m.name}".` : `Turned off ambient cue for "${m.name}".`);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 rounded border p-3 text-xs" style={{ ...border, background: "var(--bg-side)" }}>
      <div className="font-medium mb-1">Ambient cue</div>
      <p className="mb-2" style={dim}>
        {nudge === "private"
          ? "Shown only in your private Claude Code prompt band. Never sent to AI."
          : "Only this neutral 1-line cue is sent to AI when matched; your private growth note stays local-only."}
      </p>
      {err && <div className="mb-2 p-2 rounded error-box">{err}</div>}
      <label className="block mb-2" style={dim}>
        Delivery style
        <select className={field + " mt-0.5"} style={border} value={nudge} onChange={(e) => changeMode(e.target.value as NudgeMode)}>
          {NUDGE_OPTIONS.map((o) => (
            <option key={o.value || "off"} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>
      <label className="block mb-2" style={dim}>
        1-line neutral cue
        <input
          className={field + " mt-0.5"}
          style={border}
          placeholder="e.g. Consider ui-ux-pro-max for layout/contrast; keep first drafts rough."
          value={cue}
          onChange={(e) => setCue(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
        <label style={dim}>
          Topics / triggers (comma separated)
          <input className={field + " mt-0.5"} style={border} placeholder="design, UI, layout, CSS" value={trigger} onChange={(e) => setTrigger(e.target.value)} />
        </label>
        <label style={dim}>
          File globs or commands
          <input className={field + " mt-0.5"} style={border} placeholder="*.tsx, *.css, git-commit" value={globs} onChange={(e) => setGlobs(e.target.value)} />
        </label>
      </div>
      <div className="flex gap-2">
        <button type="button" className="px-2.5 py-1 rounded text-on-accent disabled:opacity-50" style={{ background: "var(--accent)" }} disabled={busy} onClick={save}>
          {busy ? "Saving…" : "Save cue"}
        </button>
        <button type="button" className="px-2 py-1" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function GrowthCard({
  m,
  saved,
  focusFull,
  drawer,
  setDrawer,
  isEditing,
  onToggleEdit,
  renderCard,
  onStatus,
  onOpenMemory,
  onOpenWorkspaceNote,
  onChanged,
  onToast,
}: {
  m: ipc.Memory;
  saved: ipc.Memory[];
  focusFull: boolean;
  drawer: Drawer | null;
  setDrawer: (d: Drawer | null) => void;
  isEditing: boolean;
  onToggleEdit: (slug: string) => void;
  renderCard: (m: ipc.Memory) => ReactNode;
  onStatus: (m: ipc.Memory, nextStatus: string, label: string) => Promise<void>;
  onOpenMemory: (slug: string) => void;
  onOpenWorkspaceNote: (relPath: string) => void;
  onChanged: () => void;
  onToast: (t: { text: string; undo?: () => Promise<void> }) => void;
}) {
  const [openEv, setOpenEv] = useState<string | null>(null);
  const parsed = parseGrowthBody(m.body);
  const kind = growthKind(m);
  const status = growthStatus(m);
  const due = isFocusDue(m);
  const cueTag = nudgeBadge(m);
  const evidence = resolveEvidence(parsed.evidence, saved);
  const activeEv: EvidenceRef | undefined = evidence.find((e) => e.label === openEv);

  const isDrawer = (mode: Drawer["mode"]) => drawer?.slug === m.slug && drawer.mode === mode;
  const toggleDrawer = (mode: Drawer["mode"]) => setDrawer(isDrawer(mode) ? null : { slug: m.slug, mode });

  return (
    <div
      className="ui-card p-3.5 text-sm"
      style={{
        borderLeft: status === "focus" ? "3px solid var(--accent)" : undefined,
      }}
    >
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <span className="font-semibold">{m.name}</span>
        {parsed.trend && (
          <span className="text-xs px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
            {parsed.trend}
          </span>
        )}
        {cueTag && (
          <span className="text-xs px-1.5 py-0.5 rounded border" style={{ ...border, background: "var(--bg-side)", color: "var(--fg-dim)" }}>
            {cueTag}
          </span>
        )}
        {status === "guardrailed" && (
          <span className="text-xs px-1.5 py-0.5 rounded inline-flex items-center gap-1" style={{ background: "var(--bg-hover)", color: "var(--fg)" }}>
            <Icon name="check" size={12} /> Guardrailed
          </span>
        )}
        {status === "focus" && due && (
          <span className="text-xs px-1.5 py-0.5 rounded font-medium" style={{ background: "var(--warn)", color: "var(--on-warn)" }}>
            Check-in due
          </span>
        )}
        {status === "focus" && !due && m.review_on && (
          <span className="text-xs" style={dim}>Check-in {m.review_on}</span>
        )}
        {status === "graduated" && m.last_confirmed && (
          <span className="text-xs" style={dim}>Graduated {m.last_confirmed}</span>
        )}
      </div>

      <p className="text-sm mb-2">{parsed.observed || m.description || m.body}</p>

      {parsed.practice && status !== "graduated" && status !== "parked" && (
        <div
          className="text-xs rounded border px-2.5 py-1.5 mb-2"
          style={{
            borderColor: status === "focus" ? "var(--accent)" : "var(--border)",
            background: "var(--bg-side)",
          }}
        >
          <strong>Try:</strong> {parsed.practice}
        </div>
      )}

      {parsed.watchFor && (
        <div className="text-xs rounded border px-2.5 py-1.5 mb-2" style={{ ...border, background: "var(--bg-side)" }}>
          <strong>Watch for overdoing it:</strong> {parsed.watchFor}
        </div>
      )}

      {parsed.extra && <p className="text-xs mb-2 whitespace-pre-wrap" style={dim}>{parsed.extra}</p>}

      {evidence.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2 text-xs">
          <span style={dim}>Evidence:</span>
          {evidence.map((ev) => (
            <button
              key={ev.label}
              type="button"
              className="px-2 py-0.5 rounded border text-xs"
              style={{
                borderColor: openEv === ev.label ? "var(--accent)" : "var(--border)",
                background: openEv === ev.label ? "var(--bg-hover)" : "transparent",
                color: ev.memory ? "var(--fg)" : "var(--fg-dim)",
              }}
              title={ev.memory ? "Click to preview this source note" : "This source note is no longer in saved memories"}
              onClick={() => setOpenEv(openEv === ev.label ? null : ev.label)}
            >
              {ev.label}
            </button>
          ))}
        </div>
      )}

      {activeEv && (
        <div className="mb-2 p-2.5 rounded border text-xs" style={{ ...border, background: "var(--bg-side)" }}>
          {activeEv.memory ? (
            <>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="font-medium">{activeEv.memory.name}</span>
                <span style={dim}>
                  {TYPE_LABELS[activeEv.memory.mtype] ?? activeEv.memory.mtype} · {activeEv.memory.scope} · confirmed {activeEv.memory.last_confirmed || "?"}
                </span>
                <button
                  type="button"
                  className="ml-auto underline"
                  style={{ color: "var(--accent)" }}
                  onClick={() => onOpenMemory(activeEv.memory!.slug)}
                >
                  Open in All memories
                </button>
              </div>
              <div className="mb-1" style={dim}>{activeEv.memory.description}</div>
              <div className="whitespace-pre-wrap">{activeEv.memory.body}</div>
            </>
          ) : (
            <div style={dim}>“{activeEv.label}” is no longer in your saved memories.</div>
          )}
        </div>
      )}

      {m.linked.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2 text-xs">
          <span style={dim}>Linked:</span>
          {m.linked.map((raw) => {
            const ref = parseArtifactLink(raw);
            return (
              <button
                key={raw}
                type="button"
                className="px-2 py-0.5 rounded border text-xs"
                style={{ borderColor: "var(--border)", color: "var(--accent)" }}
                onClick={() => (ref.kind === "memory" ? onOpenMemory(ref.target) : onOpenWorkspaceNote(ref.target))}
              >
                {ref.kind === "memory" ? `Rule: ${ref.label}` : `Note: ${ref.label}`}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {status === "focus" && (
          <>
            <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "focus", `Extended check-in for "${m.name}" by 30 days.`)}>
              Keep (+30d)
            </button>
            <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "graduated", `Graduated "${m.name}".`)}>
              Graduate
            </button>
            <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "parked", `Parked "${m.name}".`)}>
              Park
            </button>
            <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "active", `Unpinned "${m.name}".`)}>
              Unpin
            </button>
          </>
        )}

        {(status === "active" || status === "guardrailed") && (
          <>
            {kind !== "strength" && (
              <button
                type="button"
                className={btn}
                style={border}
                disabled={focusFull}
                title={focusFull ? "You already have 2 active focus areas — graduate, park or unpin one first" : "Pin as one of up to 2 monthly focus areas"}
                onClick={() => void onStatus(m, "focus", `Pinned "${m.name}" to Active focus.`)}
              >
                Focus
              </button>
            )}
            <button type="button" className={btn} style={border} onClick={() => toggleDrawer("promote")}>
              {kind === "strength" ? "Turn into Standard…" : "Turn into Rule…"}
            </button>
            <button type="button" className={btn} style={border} onClick={() => toggleDrawer("artifact")}>
              Draft Skill / Agent…
            </button>
            <button type="button" className={btn} style={border} onClick={() => toggleDrawer("cue")}>
              Ambient cue…
            </button>
            {kind !== "strength" && (
              <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "graduated", `Graduated "${m.name}".`)}>
                Graduate
              </button>
            )}
            <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "parked", `Parked "${m.name}".`)}>
              Park
            </button>
          </>
        )}

        {status === "focus" && (
          <>
            <button type="button" className={btn} style={border} onClick={() => toggleDrawer("promote")}>
              {kind === "strength" ? "Turn into Standard…" : "Turn into Rule…"}
            </button>
            <button type="button" className={btn} style={border} onClick={() => toggleDrawer("artifact")}>
              Draft Skill / Agent…
            </button>
            <button type="button" className={btn} style={border} onClick={() => toggleDrawer("cue")}>
              Ambient cue…
            </button>
          </>
        )}

        {status === "graduated" && (
          <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "active", `Reopened "${m.name}".`)}>
            Reopen
          </button>
        )}

        {status === "parked" && (
          <button type="button" className={btn} style={border} onClick={() => void onStatus(m, "active", `Restored "${m.name}".`)}>
            Restore
          </button>
        )}

        <button
          type="button"
          className={btn + " ml-auto"}
          style={border}
          onClick={() => {
            setDrawer(null);
            onToggleEdit(m.slug);
          }}
        >
          {isEditing ? "Close edit" : "Edit"}
        </button>
      </div>

      {(isDrawer("promote") || isDrawer("artifact")) && (
        <GrowthDraftPanel
          entry={m}
          mode={drawer!.mode as "promote" | "artifact"}
          onOpenWorkspaceNote={onOpenWorkspaceNote}
          onSaved={(text) => {
            setDrawer(null);
            onChanged();
            onToast({ text });
          }}
          onClose={() => setDrawer(null)}
        />
      )}

      {isDrawer("cue") && (
        <CueEditor
          m={m}
          onSaved={(text) => {
            setDrawer(null);
            onChanged();
            onToast({ text });
          }}
          onCancel={() => setDrawer(null)}
        />
      )}

      {isEditing && <div className="mt-2">{renderCard(m)}</div>}
    </div>
  );
}

/** The private growth profile: strengths, watch-outs and areas to grow, proposed from your saved memories on request. */
export function GrowthView({ saved, inbox, renderCard, editingSlug, onToggleEdit, onChanged, onOpenMemory, onOpenWorkspaceNote, onToast }: {
  saved: ipc.Memory[];
  inbox: number;
  renderCard: (m: ipc.Memory) => ReactNode;
  editingSlug: string | null;
  onToggleEdit: (slug: string) => void;
  onChanged: () => void;
  onOpenMemory: (slug: string) => void;
  onOpenWorkspaceNote: (relPath: string) => void;
  onToast: (t: { text: string; undo?: () => Promise<void> }) => void;
}) {
  const [info, setInfo] = useState<ipc.GrowthInfo | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [testPrompt, setTestPrompt] = useState("");
  const [testFile, setTestFile] = useState("");
  const [testCmd, setTestCmd] = useState("");
  const [testLocal, setTestLocal] = useState(false);
  const [testResult, setTestResult] = useState<ipc.NudgeTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [activity, setActivity] = useState<ipc.NudgeActivity[]>([]);
  const [feedbackBusy, setFeedbackBusy] = useState<string | null>(null);

  const loadInfo = () => ipc.memoryGrowthInfo().then(setInfo).catch((e) => setErr(friendlyError(e)));
  const loadActivity = () => ipc.memoryNudgeActivity().then(setActivity).catch(() => {});

  useEffect(() => {
    let live = true;
    // initial fetch from the backend
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadInfo();
    ipc.memoryNudgeActivity().then((a) => live && setActivity(a)).catch(() => {});
    ipc
      .getAiSettings()
      .then((s) => ipc.listModels({ ...s, provider: "ollama" }))
      .then((m) => live && setModels(m))
      .catch(() => live && setModels([])); // Ollama not running: the picker just stays empty
    return () => {
      live = false;
    };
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
  const { focus, activeGroups, parked, graduated } = partitionGrowthEntries(entries);
  const focusFull = focus.length >= 2;

  const handleStatus = async (m: ipc.Memory, nextStatus: string, label: string) => {
    const prevStatus = m.status || "active";
    const prevReviewOn = m.review_on || null;
    setErr("");
    try {
      await ipc.memorySetGrowthStatus(m.slug, nextStatus);
      setDrawer(null);
      onChanged();
      onToast({
        text: label,
        undo: async () => {
          await ipc.memorySetGrowthStatus(m.slug, prevStatus, prevReviewOn);
          onChanged();
        },
      });
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  const handleOpenWorkspaceNote = (relPath: string) => {
    if (!useStore.getState().workspace) {
      setErr("Open the notes workspace containing this file first to view it in the editor.");
      return;
    }
    onOpenWorkspaceNote(relPath);
  };

  const exportReport = async (kind: "md" | "html" | "docx" | "pdf") => {
    setExportOpen(false);
    setErr("");
    try {
      const md = buildGrowthReport(entries, saved);
      const title = "Private Growth & Reflection Report";
      if (kind === "pdf") {
        printHtml(noteToHtmlDocument(title, md));
        return;
      }
      const target = await save({ defaultPath: `growth-report.${kind}`, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
      if (!target) return;
      const bytes =
        kind === "md"
          ? new TextEncoder().encode(md)
          : kind === "html"
            ? new TextEncoder().encode(noteToHtmlDocument(title, md))
            : await markdownToDocx(md);
      await ipc.exportWrite(target, bytes);
      onToast({ text: `Saved ${target}.` });
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  const runNudgeTest = async () => {
    setTesting(true);
    setErr("");
    try {
      setTestResult(await ipc.memoryTestNudge(testPrompt, testFile.trim() || null, testCmd.trim() || null, testLocal));
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setTesting(false);
    }
  };

  const renderGrowthCard = (m: ipc.Memory) => (
    <GrowthCard
      key={m.slug + m.status + m.review_on + m.linked.join(",") + m.nudge + m.cue + m.file_globs.join(",") + m.last_confirmed + m.body.length}
      m={m}
      saved={saved}
      focusFull={focusFull}
      drawer={drawer}
      setDrawer={setDrawer}
      isEditing={editingSlug === m.slug}
      onToggleEdit={onToggleEdit}
      renderCard={renderCard}
      onStatus={handleStatus}
      onOpenMemory={onOpenMemory}
      onOpenWorkspaceNote={handleOpenWorkspaceNote}
      onChanged={onChanged}
      onToast={onToast}
    />
  );

  return (
    <>
      <p className="text-xs mb-3" style={dim}>
        A private view of your strengths and watch-outs, drawn from the lessons, corrections and preferences you've saved. Growth notes stay local-only; rules or skills you create from them are neutral and shareable.
      </p>

      <div className="ui-card p-4 mb-4 text-sm">
        {info && (
          <div className="text-xs mb-2" style={dim}>
            Runs {info.local ? <strong>on this machine</strong> : <strong>with {PROVIDER_LABEL[info.provider as ipc.AiSettings["provider"]] ?? "your cloud provider"}</strong>} using <strong>{info.model}</strong>. Last analysis: {analysisDate(info.last_analysis)}.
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
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="px-3 py-1 rounded text-on-accent text-sm disabled:opacity-50" style={{ background: "var(--accent)" }} disabled={busy} onClick={run}>
            {busy ? "Analysing…" : "Analyse my memories"}
          </button>
          {busy && <span className="text-xs" style={dim}>This can take a minute on a local model.</span>}
          {!busy && inbox > 0 && <span className="text-xs" style={dim}>{inbox} proposal{inbox === 1 ? "" : "s"} in your Inbox</span>}
          {entries.length > 0 && (
            <div className="relative ml-auto">
              <button
                type="button"
                className="px-2.5 py-1 rounded border text-xs inline-flex items-center gap-1"
                style={border}
                aria-expanded={exportOpen}
                onClick={() => setExportOpen((o) => !o)}
              >
                Export report
                <Icon name="chevronDown" size={12} />
              </button>
              {exportOpen && (
                <div className="absolute right-0 z-40 mt-1 rounded border shadow-lg text-xs" style={{ background: "var(--bg)", ...border, minWidth: 180 }}>
                  {(
                    [
                      ["md", "Markdown (.md)"],
                      ["html", "HTML page"],
                      ["docx", "Word document (.docx)"],
                      ["pdf", "Print / save as PDF…"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className="block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)]"
                      onClick={() => void exportReport(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {err && <div role="alert" className="mt-2 p-2 rounded text-xs error-box">{err}</div>}
        {msg && <p className="text-xs mt-2">{msg}</p>}
      </div>

      {entries.length === 0 && <p className="text-sm" style={dim}>Nothing in your growth profile yet. Run an analysis, then approve what looks right in the Inbox.</p>}

      <details className="rounded border mb-3" style={border}>
        <summary className="px-3 py-2 text-xs font-medium cursor-pointer select-none" style={dim}>
          Test live nudges (preview what fires for a prompt or edit)
        </summary>
        <div className="px-3 pb-3 text-xs">
          <label className="block mb-2" style={dim}>
            Sample prompt
            <input
              className={field + " mt-0.5"}
              style={border}
              placeholder="e.g. Let's rethink the layout of the Settings dialog"
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
            <label style={dim}>
              File path (optional)
              <input className={field + " mt-0.5"} style={border} placeholder="e.g. src/components/Settings.tsx" value={testFile} onChange={(e) => setTestFile(e.target.value)} />
            </label>
            <label style={dim}>
              Command (optional)
              <input className={field + " mt-0.5"} style={border} placeholder="e.g. git commit -m 'wip'" value={testCmd} onChange={(e) => setTestCmd(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <label className="flex items-center gap-1.5" style={dim}>
              <input type="checkbox" checked={testLocal} onChange={(e) => setTestLocal(e.target.checked)} />
              Local model (include local-only memories)
            </label>
            <button type="button" className="px-2.5 py-1 rounded border ml-auto disabled:opacity-50" style={border} disabled={testing} onClick={runNudgeTest}>
              {testing ? "Testing…" : "Test"}
            </button>
          </div>
          {testResult && (
            <div className="rounded border p-2.5" style={{ ...border, background: "var(--bg-side)" }}>
              {testResult.llm.length === 0 && testResult.private.length === 0 && (
                <div style={dim}>Nothing would fire for this input (staying quiet).</div>
              )}
              {testResult.llm.length > 0 && (
                <div className="mb-2">
                  <div className="font-medium mb-1">Sent to AI</div>
                  {testResult.llm.map((hit) => (
                    <div key={hit.id} className="mb-1">
                      <span className="px-1.5 py-0.5 rounded mr-1.5" style={{ background: "var(--bg-hover)" }}>{hit.mode}</span>
                      <strong>{hit.name}</strong> <span style={dim}>({hit.matched_by})</span>: {hit.cue}
                    </div>
                  ))}
                  {testResult.context && (
                    <details className="mt-1">
                      <summary className="cursor-pointer select-none" style={dim}>Raw hook context</summary>
                      <pre className="mt-1 p-2 rounded border whitespace-pre-wrap overflow-x-auto" style={{ ...border, background: "var(--bg)" }}>{testResult.context}</pre>
                    </details>
                  )}
                </div>
              )}
              {testResult.private.length > 0 && (
                <div>
                  <div className="font-medium mb-1">Private band only (never sent to AI)</div>
                  {testResult.private.map((hit) => (
                    <div key={hit.id}>
                      <strong>{hit.name}</strong> <span style={dim}>({hit.matched_by})</span>: {hit.cue}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </details>

      <details className="ui-card mb-3">
        <summary className="px-3 py-2 text-xs font-medium cursor-pointer select-none" style={dim}>
          Recent live nudges ({activity.length})
        </summary>
        <div className="px-3 pb-3 text-xs space-y-2">
          {activity.length === 0 ? (
            <p style={dim}>
              No live nudges logged yet. When Claude Code triggers a prompt or tool hook that matches an active cue, it appears here for 1-click tuning.
            </p>
          ) : (
            activity.map((item, idx) => {
              const slug = item.id.startsWith("memory:") ? item.id.slice("memory:".length) : null;
              const isBusy = feedbackBusy === item.id;
              const sendFeedback = async (action: "helpful" | "noisy" | "snooze" | "disable") => {
                setFeedbackBusy(item.id);
                try {
                  await ipc.memoryNudgeFeedback(item.id, action);
                  await loadActivity();
                  if (action === "helpful" || action === "disable") onChanged();
                  const msg =
                    action === "helpful"
                      ? `Confirmed "${item.name}".`
                      : action === "snooze"
                        ? `Snoozed "${item.name}" for 24h.`
                        : action === "noisy"
                          ? `Snoozed "${item.name}" for 7 days.`
                          : `Turned off ambient cue for "${item.name}".`;
                  onToast({ text: msg });
                } catch (e) {
                  setErr(friendlyError(e));
                } finally {
                  setFeedbackBusy(null);
                }
              };
              return (
                <div key={`${item.ts}:${item.id}:${idx}`} className="rounded border p-2.5" style={{ ...border, background: "var(--bg-side)" }}>
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)" }}>{item.mode}</span>
                    <strong>{item.name}</strong>
                    <span style={dim}>· {item.matched_by}</span>
                    {item.feedback && (
                      <span className="px-1.5 py-0.5 rounded" style={{ background: "var(--bg-hover)", color: "var(--accent)" }}>
                        {item.feedback}
                      </span>
                    )}
                    <span className="ml-auto" style={dim}>{new Date(item.ts * 1000).toLocaleString()}</span>
                  </div>
                  <div className="mb-2">{item.cue}</div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className={btn} style={border} disabled={isBusy} onClick={() => void sendFeedback("helpful")}>Helpful</button>
                    <button type="button" className={btn} style={border} disabled={isBusy} onClick={() => void sendFeedback("snooze")}>Snooze 24h</button>
                    <button type="button" className={btn} style={border} disabled={isBusy} onClick={() => void sendFeedback("noisy")}>Too noisy (7d)</button>
                    {slug && (
                      <>
                        <button type="button" className={btn} style={border} disabled={isBusy} onClick={() => void sendFeedback("disable")}>Turn off</button>
                        <button type="button" className={btn} style={border} onClick={() => onOpenMemory(slug)}>Edit</button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </details>

      {focus.length > 0 && (
        <div className="mb-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide mb-2" style={dim}>Active focus ({focus.length}/2)</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{focus.map(renderGrowthCard)}</div>
        </div>
      )}

      {activeGroups.map((g) => (
        <div key={g.label} className="mb-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide mb-2" style={dim}>{g.label}</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{g.items.map(renderGrowthCard)}</div>
        </div>
      ))}

      {graduated.length > 0 && (
        <details className="rounded border mb-2" style={border}>
          <summary className="px-3 py-2 text-xs font-semibold uppercase cursor-pointer select-none" style={dim}>
            Graduated wins ({graduated.length})
          </summary>
          <div className="px-3 pb-2">{graduated.map(renderGrowthCard)}</div>
        </details>
      )}

      {parked.length > 0 && (
        <details className="rounded border mb-2" style={border}>
          <summary className="px-3 py-2 text-xs font-semibold uppercase cursor-pointer select-none" style={dim}>
            Parked ({parked.length})
          </summary>
          <div className="px-3 pb-2">{parked.map(renderGrowthCard)}</div>
        </details>
      )}
    </>
  );
}
