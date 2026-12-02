import { useEffect, useMemo, useState } from "react";
import * as ipc from "../lib/ipc";
import { friendlyError } from "../lib/errors";
import { domainSuggestions, memoryTitle, projectNames, toEdit } from "../lib/memory";

const PRESET_TASKS = [
  "Build a minimalist SaaS pricing page",
  "Create an interactive 3D product hero in Blender",
  "Audit REST API authentication and SQL queries",
  "Produce a 30s launch motion video in React",
];

/** Live AI Context Inspector: Task Router simulator (`hub_plan`) + Session Briefing budget (`memory_briefing`). */
export function AiContextView({
  subtab,
  onChangeSubtab,
  saved,
  libraryItems,
  hubItems,
  onJumpToolbox,
  onChanged,
  onToast,
}: {
  subtab: "simulator" | "briefing";
  onChangeSubtab: (t: "simulator" | "briefing") => void;
  saved: ipc.Memory[];
  libraryItems: ipc.LibraryItem[];
  hubItems: ipc.HubResource[];
  onJumpToolbox: (kind: "hub" | "skill", key: string) => void;
  onChanged: () => void;
  onToast: (t: { text: string }) => void;
}) {
  // Simulator state
  const [task, setTask] = useState(PRESET_TASKS[0]);
  const [simLocal, setSimLocal] = useState(false);
  const [plan, setPlan] = useState<ipc.TaskPlanOverview | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planErr, setPlanErr] = useState("");

  // Briefing state
  const projects = useMemo(() => projectNames(saved), [saved]);
  const domains = useMemo(() => domainSuggestions(saved), [saved]);
  const [project, setProject] = useState("");
  const [domain, setDomain] = useState("");
  const [briefLocal, setBriefLocal] = useState(false);
  const [briefText, setBriefText] = useState("");
  const [briefBusy, setBriefBusy] = useState(true);
  const [briefErr, setBriefErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const runPlan = async (queryText = task, local = simLocal) => {
    if (!queryText.trim()) return;
    setPlanBusy(true);
    setPlanErr("");
    try {
      const res = await ipc.hubPlan(queryText, local);
      setPlan(res);
    } catch (e) {
      setPlanErr(friendlyError(e));
    } finally {
      setPlanBusy(false);
    }
  };

  useEffect(() => {
    if (subtab === "simulator") {
      void runPlan(task, simLocal);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run automatically when switching to simulator or toggling local view
  }, [subtab, simLocal]);

  useEffect(() => {
    if (subtab !== "briefing") return;
    let live = true;
    setBriefBusy(true);
    ipc
      .memoryBriefingPreview(project || undefined, domain.trim() || undefined, briefLocal)
      .then((out) => {
        if (!live) return;
        setBriefText(out);
        setBriefErr("");
        setBriefBusy(false);
      })
      .catch((e) => {
        if (!live) return;
        setBriefErr(friendlyError(e));
        setBriefBusy(false);
      });
    return () => {
      live = false;
    };
  }, [subtab, project, domain, briefLocal, saved, libraryItems, hubItems]);

  const savedPct =
    plan && plan.naive_tokens > 0
      ? Math.max(0, Math.round((1 - plan.routed_tokens / plan.naive_tokens) * 1000) / 10)
      : 0;

  const briefTokens = briefText ? Math.max(1, Math.ceil(briefText.length / 4)) : 0;
  const budgetCap = 2500;
  const briefPct = Math.min(100, Math.round((briefTokens / budgetCap) * 100));

  const alwaysMemories = useMemo(() => saved.filter((m) => m.surface === "always"), [saved]);
  const pinnedHub = useMemo(() => hubItems.filter((h) => h.pinned), [hubItems]);
  const pinnedSkills = useMemo(() => libraryItems.filter((i) => i.pinned), [libraryItems]);

  const toggleMemoryAlways = async (m: ipc.Memory) => {
    try {
      const nextSurface = m.surface === "always" ? "digest" : "always";
      await ipc.memoryEdit({ ...toEdit(m, false), surface: nextSurface });
      onChanged();
      onToast({ text: nextSurface === "always" ? `Pinned "${memoryTitle(m)}" upfront.` : `Moved "${memoryTitle(m)}" to digest.` });
    } catch (e) {
      onToast({ text: friendlyError(e) });
    }
  };

  const toggleHubPin = async (h: ipc.HubResource) => {
    try {
      await ipc.hubSave({ ...h, pinned: !h.pinned });
      onChanged();
      onToast({ text: !h.pinned ? `Pinned "${h.name}" upfront.` : `Moved "${h.name}" to on-demand.` });
    } catch (e) {
      onToast({ text: friendlyError(e) });
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4 text-xs">
      <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--border)", background: "var(--bg-side)" }}>
        <button
          type="button"
          className="px-3 py-1.5 rounded-md"
          style={{
            background: subtab === "simulator" ? "var(--bg-surface-2)" : undefined,
            color: subtab === "simulator" ? "var(--fg)" : "var(--fg-dim)",
            fontWeight: subtab === "simulator" ? 600 : 400,
          }}
          onClick={() => onChangeSubtab("simulator")}
        >
          Task Router (hub_plan)
        </button>
        <button
          type="button"
          className="px-3 py-1.5 rounded-md"
          style={{
            background: subtab === "briefing" ? "var(--bg-surface-2)" : undefined,
            color: subtab === "briefing" ? "var(--fg)" : "var(--fg-dim)",
            fontWeight: subtab === "briefing" ? 600 : 400,
          }}
          onClick={() => onChangeSubtab("briefing")}
        >
          Session Briefing Budget
        </button>
      </div>

      {subtab === "simulator" ? (
        <>
          <div className="ui-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-sm">Test what paperRock hands an AI for any prompt</div>
              <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--fg-dim)" }}>
                <input type="checkbox" checked={simLocal} onChange={(e) => setSimLocal(e.target.checked)} />
                <span>Local model view</span>
              </label>
            </div>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void runPlan(task, simLocal);
              }}
            >
              <input
                type="text"
                aria-label="Test task prompt"
                value={task}
                onChange={(e) => setTask(e.target.value)}
                placeholder="Describe a task (e.g. build a SaaS landing page)…"
                className="flex-1 min-w-[14rem] px-3 py-2 rounded-lg border bg-transparent text-sm outline-none"
                style={{ borderColor: "var(--border-strong)" }}
              />
              <button
                type="submit"
                disabled={planBusy}
                className="px-3.5 py-2 rounded-lg font-semibold text-on-accent disabled:opacity-50"
                style={{ background: "var(--accent)" }}
              >
                {planBusy ? "Routing…" : "Run Router"}
              </button>
            </form>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_TASKS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="px-2.5 py-1 rounded-full border hover:bg-[var(--bg-hover)]"
                  style={{
                    borderColor: "var(--border)",
                    background: task === preset ? "var(--accent-soft)" : undefined,
                    color: task === preset ? "var(--accent)" : "var(--fg-dim)",
                  }}
                  onClick={() => {
                    setTask(preset);
                    void runPlan(preset, simLocal);
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {planErr && (
            <div role="alert" className="p-3 rounded-lg error-box flex items-center justify-between">
              <span>{planErr}</span>
              <button type="button" className="underline" onClick={() => void runPlan(task, simLocal)}>
                Retry
              </button>
            </div>
          )}

          {planBusy && !plan ? (
            <div className="ui-card p-4 space-y-2.5">
              <div className="h-5 w-48 rounded pr-skel" />
              <div className="h-12 rounded pr-skel" />
              <div className="h-12 rounded pr-skel" />
            </div>
          ) : plan ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="ui-card p-4 md:col-span-2 space-y-3">
                <div className="font-semibold text-sm">Matched Workflow Recipes &amp; Routed Tools</div>
                {plan.recipes.length === 0 && plan.resources.length === 0 && plan.playbooks.length === 0 ? (
                  <p style={{ color: "var(--fg-dim)" }}>
                    No exact recipe or capability matched this prompt yet. Try another prompt or ingest more toolkits.
                  </p>
                ) : (
                  <>
                    {plan.recipes.map((r) => (
                      <div key={r.slug} className="rounded-lg border p-3 space-y-2" style={{ borderColor: "var(--border)", background: "var(--bg-surface-2)" }}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{r.name}</span>
                          <span className="px-2 py-0.5 rounded-full" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                            {r.stack}
                          </span>
                        </div>
                        <p style={{ color: "var(--fg-dim)" }}>{r.description}</p>
                        <div className="flex flex-wrap items-center gap-1 font-mono">
                          {r.steps.map((st, idx) => (
                            <span key={`${st.resource}-${idx}`} className="inline-flex items-center gap-1">
                              <span className="px-1.5 py-0.5 rounded border" style={{ borderColor: "var(--border)" }}>
                                {st.resource}
                              </span>
                              {idx < r.steps.length - 1 && <span style={{ color: "var(--fg-dim)" }}>→</span>}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}

                    {plan.resources.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="font-semibold" style={{ color: "var(--fg-dim)" }}>Hub Toolkits</div>
                        {plan.resources.map((h) => (
                          <button
                            key={`${h.resource_slug}-${h.matched_subitem?.name ?? ""}`}
                            type="button"
                            className="w-full text-left p-2.5 rounded-lg border flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)]"
                            style={{ borderColor: "var(--border)" }}
                            onClick={() => onJumpToolbox("hub", h.resource_slug)}
                          >
                            <span className="min-w-0 truncate">
                              <strong>{h.resource_name}</strong>
                              {h.matched_subitem ? ` / ${h.matched_subitem.name}` : ""}
                              <span style={{ color: "var(--fg-dim)" }}> · {h.stack}</span>
                            </span>
                            <span className="font-mono shrink-0" style={{ color: "var(--mint)" }}>Inspect →</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {plan.playbooks.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="font-semibold" style={{ color: "var(--fg-dim)" }}>Vault Playbooks</div>
                        {plan.playbooks.map((pb) => (
                          <button
                            key={`${pb.kind}:${pb.name}`}
                            type="button"
                            className="w-full text-left p-2.5 rounded-lg border flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)]"
                            style={{ borderColor: "var(--border)" }}
                            onClick={() => onJumpToolbox("skill", `${pb.kind}:${pb.name}`)}
                          >
                            <span className="min-w-0 truncate">
                              <strong className="font-mono">{pb.name}</strong>
                              <span style={{ color: "var(--fg-dim)" }}> · {pb.kind} · {pb.stack}</span>
                            </span>
                            <span className="font-mono shrink-0" style={{ color: "var(--mint)" }}>Inspect →</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="space-y-3">
                <div className="ui-card p-4 space-y-1.5">
                  <div className="font-semibold">Token Efficiency</div>
                  <div className="text-xl font-bold font-mono pr-num" style={{ color: "var(--mint)" }}>
                    {savedPct}% saved
                  </div>
                  <div style={{ color: "var(--fg-dim)" }}>
                    ~{plan.routed_tokens.toLocaleString()} routed vs. ~{plan.naive_tokens.toLocaleString()} naive prompt dump.
                  </div>
                </div>

                <div className="ui-card p-4 space-y-2">
                  <div className="font-semibold">Personal Taste Injected</div>
                  {plan.taste_notes.length === 0 ? (
                    <p style={{ color: "var(--fg-dim)" }}>No linked personal taste rules for these capabilities yet.</p>
                  ) : (
                    plan.taste_notes.map((n) => (
                      <div key={n.slug} className="p-2 rounded border" style={{ borderColor: "var(--border)", background: "var(--bg-surface-2)" }}>
                        <div className="font-medium">{n.description || n.slug}</div>
                        {n.body && <div className="mt-0.5 line-clamp-2" style={{ color: "var(--fg-dim)" }}>{n.body}</div>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="ui-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-sm">Session Briefing Token Budget</div>
                <div style={{ color: "var(--fg-dim)" }}>
                  Sent upfront via <span className="font-mono">memory_briefing(project, domain)</span> when an IDE connects.
                </div>
              </div>
              <div className="font-mono font-semibold text-sm pr-num">
                ~{briefTokens.toLocaleString()} / {budgetCap.toLocaleString()} tokens ({briefPct}%)
              </div>
            </div>

            <div className="w-full h-2.5 rounded-full overflow-hidden" style={{ background: "var(--bg-surface-2)" }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${briefPct}%`,
                  background: briefTokens > budgetCap ? "var(--warn)" : "var(--mint)",
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <select
                aria-label="Preview project scope"
                className="px-2 py-1 rounded border bg-transparent text-xs"
                style={{ borderColor: "var(--border)" }}
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                <option value="">All / global</option>
                {projects.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <input
                list="briefing-domains-list"
                placeholder="Focus domain (e.g. ui, security)"
                className="px-2 py-1 rounded border bg-transparent text-xs flex-1 min-w-[11rem]"
                style={{ borderColor: "var(--border)" }}
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
              <datalist id="briefing-domains-list">
                {domains.map((d) => <option key={d} value={d} />)}
              </datalist>
              <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--fg-dim)" }}>
                <input type="checkbox" checked={briefLocal} onChange={(e) => setBriefLocal(e.target.checked)} />
                <span>Local model</span>
              </label>
              <button
                type="button"
                className="px-2.5 py-1 rounded border hover:bg-[var(--bg-hover)]"
                style={{ borderColor: "var(--border)" }}
                onClick={() => setShowRaw((v) => !v)}
              >
                {showRaw ? "Hide markdown" : "View markdown"}
              </button>
              <button
                type="button"
                disabled={!briefText}
                className="px-2.5 py-1 rounded border hover:bg-[var(--bg-hover)] disabled:opacity-40"
                style={{ borderColor: "var(--border)" }}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(briefText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  } catch {
                    // ignore
                  }
                }}
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>

            {briefErr && <div className="p-2.5 rounded error-box">{briefErr}</div>}
            {briefBusy && <div className="h-16 rounded pr-skel" />}
            {showRaw && !briefBusy && !briefErr && (
              <pre className="p-3 rounded-lg border font-mono whitespace-pre-wrap max-h-72 overflow-y-auto" style={{ borderColor: "var(--border)", background: "var(--bg)" }}>
                {briefText}
              </pre>
            )}
          </div>

          <div className="ui-card overflow-hidden divide-y" style={{ borderColor: "var(--border)" }}>
            <div className="px-4 py-2.5 font-semibold" style={{ background: "var(--bg-surface-2)" }}>
              Pinned Upfront Items ({alwaysMemories.length + pinnedHub.length + pinnedSkills.length})
            </div>
            {alwaysMemories.map((m) => (
              <div key={m.slug} className="px-4 py-2.5 flex items-center justify-between gap-3" style={{ borderColor: "var(--border)" }}>
                <span className="truncate">
                  <strong>{memoryTitle(m)}</strong>
                  <span style={{ color: "var(--fg-dim)" }}> · {m.mtype}</span>
                </span>
                <button
                  type="button"
                  className="px-2.5 py-1 rounded border hover:bg-[var(--bg-hover)] shrink-0"
                  style={{ borderColor: "var(--border)", color: "var(--mint)" }}
                  onClick={() => void toggleMemoryAlways(m)}
                >
                  Unpin
                </button>
              </div>
            ))}
            {pinnedHub.map((h) => (
              <div key={h.slug} className="px-4 py-2.5 flex items-center justify-between gap-3" style={{ borderColor: "var(--border)" }}>
                <span className="truncate">
                  <strong>{h.name}</strong>
                  <span style={{ color: "var(--fg-dim)" }}> · Toolkit · {h.stack}</span>
                </span>
                <button
                  type="button"
                  className="px-2.5 py-1 rounded border hover:bg-[var(--bg-hover)] shrink-0"
                  style={{ borderColor: "var(--border)", color: "var(--mint)" }}
                  onClick={() => void toggleHubPin(h)}
                >
                  Unpin
                </button>
              </div>
            ))}
            {pinnedSkills.map((i) => (
              <div key={`${i.kind}:${i.name}`} className="px-4 py-2.5 flex items-center justify-between gap-3" style={{ borderColor: "var(--border)" }}>
                <span className="truncate">
                  <strong className="font-mono">{i.name}</strong>
                  <span style={{ color: "var(--fg-dim)" }}> · {i.kind}</span>
                </span>
                <button
                  type="button"
                  className="px-2.5 py-1 rounded border hover:bg-[var(--bg-hover)] shrink-0"
                  style={{ borderColor: "var(--border)", color: "var(--mint)" }}
                  onClick={() => onJumpToolbox("skill", `${i.kind}:${i.name}`)}
                >
                  Inspect
                </button>
              </div>
            ))}
            {alwaysMemories.length === 0 && pinnedHub.length === 0 && pinnedSkills.length === 0 && (
              <div className="p-4" style={{ color: "var(--fg-dim)" }}>
                Nothing pinned upfront yet. Pin key decisions or capabilities to include them at session start.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
