import { useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { Icon } from "./icons";
import { kindLabel } from "../lib/skills";
import { summarizePlaybooksByStack, unifiedStackCounts } from "../lib/toolbox";
import { HubView } from "./HubView";
import { SkillsView } from "./SkillsView";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const field = "w-full px-2 py-1 rounded border bg-transparent outline-none text-sm";
const primary = "px-3 py-1 rounded text-on-accent text-sm";
const secondary = "px-3 py-1 rounded border text-sm";

type Toast = { text: string; undo?: () => Promise<void> };
type ToolboxTypeFilter = "all" | "recipes" | "toolkits" | "skills" | "agents" | "commands";

/** Unified Toolbox: combines Workflow Recipes, Skills/Agents/Commands, and external Hub Toolkits under one Stack taxonomy with zero-friction Smart Ingest. */
export function ToolboxView({
  savedMemories,
  libraryItems,
  hubItems,
  focusSkill,
  focusHub,
  onOpenMemory,
  onChanged,
  onToast,
}: {
  savedMemories: ipc.Memory[];
  libraryItems: ipc.LibraryItem[];
  hubItems: ipc.HubResource[];
  focusSkill?: string | null;
  focusHub?: string | null;
  onOpenMemory: (slug: string) => void;
  onChanged: () => void;
  onToast: (t?: Toast) => void;
}) {
  const [query, setQuery] = useState("");
  const [stackFilter, setStackFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<ToolboxTypeFilter>("all");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [localFocusSkill, setLocalFocusSkill] = useState<string | null>(null);
  const [localFocusHub, setLocalFocusHub] = useState<string | null>(null);
  const [err, setErr] = useState("");

  // Universal Smart Ingest state
  const [ingestOpen, setIngestOpen] = useState(false);
  const [rawSources, setRawSources] = useState("");
  const [ingestBusy, setIngestBusy] = useState(false);
  const [ingestSummary, setIngestSummary] = useState<ipc.SmartIngestResult | null>(null);

  // Offline re-index & AI Organize state
  const [reindexing, setReindexing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProposal, setAiProposal] = useState<ipc.AiOrganizeProposal | null>(null);
  const [selectedStackSlugs, setSelectedStackSlugs] = useState<Record<string, boolean>>({});
  const [selectedRecipeSlugs, setSelectedRecipeSlugs] = useState<Record<string, boolean>>({});
  const [aiApplying, setAiApplying] = useState(false);

  const effectiveFocusSkill = localFocusSkill ?? focusSkill ?? null;
  const effectiveFocusHub = localFocusHub ?? focusHub ?? null;

  const stacks = useMemo(
    () => unifiedStackCounts(libraryItems, hubItems),
    [libraryItems, hubItems],
  );

  const stats = useMemo(() => {
    const activePlaybooks = libraryItems.filter((i) => i.pinned || i.synthesized).length;
    const pinnedToolkits = hubItems.filter((h) => h.pinned).length;
    const synthCount = libraryItems.filter((i) => i.synthesized).length;
    const skillsCount = libraryItems.filter((i) => i.kind === "skills").length;
    const agentsCount = libraryItems.filter((i) => i.kind === "agents").length;
    const commandsCount = libraryItems.filter((i) => i.kind === "commands").length;
    const subitemsCount = hubItems.reduce((acc, h) => acc + h.subitems.length, 0);
    return {
      activeTotal: activePlaybooks + pinnedToolkits,
      synthCount,
      skillsCount,
      agentsCount,
      commandsCount,
      toolkitsCount: hubItems.length,
      subitemsCount,
      totalAll: libraryItems.length + hubItems.length,
    };
  }, [libraryItems, hubItems]);

  const bumpRefresh = () => {
    setRefreshVersion((v) => v + 1);
    onChanged();
  };

  const runSmartIngest = async () => {
    if (!rawSources.trim()) {
      setErr("Paste one or more GitHub URLs, a video resource list, or choose a local folder.");
      return;
    }
    setIngestBusy(true);
    setErr("");
    try {
      const res = await ipc.hubSmartIngest(rawSources);
      setIngestSummary(res);
      if (res.sources.length > 0) {
        bumpRefresh();
        const playbookCount = res.sources.reduce((n, s) => n + s.imported_playbooks.length, 0);
        const kitCount = res.sources.filter((s) => s.route === "toolkit").length;
        const parts: string[] = [];
        if (playbookCount > 0) parts.push(`${playbookCount} playbook(s)`);
        if (kitCount > 0) parts.push(`${kitCount} toolkit(s)`);
        if (parts.length > 0) {
          onToast({ text: `Added ${parts.join(" and ")} to your Toolbox.` });
        } else {
          onToast({ text: "Scanned sources — all playbooks were already up to date." });
        }
        if (res.failed.length === 0) {
          setRawSources("");
        }
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setIngestBusy(false);
    }
  };

  const reindexFilesOnly = async () => {
    if (reindexing) return;
    setReindexing(true);
    setErr("");
    try {
      const updated = await ipc.hubReindexAll(false);
      bumpRefresh();
      onToast({ text: `Re-indexed ${updated.length} Toolkit(s) offline (stacks preserved).` });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setReindexing(false);
    }
  };

  const runAiOrganize = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setErr("");
    try {
      const proposal = await ipc.hubAiOrganize();
      setAiProposal(proposal);
      setSelectedStackSlugs(Object.fromEntries(proposal.stack_changes.map((s) => [s.slug, true])));
      setSelectedRecipeSlugs(Object.fromEntries(proposal.recipes.map((r) => [r.slug, true])));
      if (proposal.stack_changes.length === 0 && proposal.recipes.length === 0) {
        onToast({ text: "Your Toolbox stacks and recipes already look clean — no changes proposed." });
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setAiBusy(false);
    }
  };

  const applyAiOrganize = async () => {
    if (!aiProposal || aiApplying) return;
    setAiApplying(true);
    setErr("");
    try {
      const stacksToApply = aiProposal.stack_changes.filter((s) => selectedStackSlugs[s.slug]);
      const recipesToApply = aiProposal.recipes.filter((r) => selectedRecipeSlugs[r.slug]);
      const [sCount, rCount] = await ipc.hubApplyAiOrganize(stacksToApply, recipesToApply);
      setAiProposal(null);
      bumpRefresh();
      onToast({ text: `Applied ${sCount} stack update(s) and ${rCount} workflow recipe(s).` });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setAiApplying(false);
    }
  };

  const showHub = typeFilter === "all" || typeFilter === "recipes" || typeFilter === "toolkits";
  const showSkills =
    typeFilter === "all" ||
    typeFilter === "skills" ||
    typeFilter === "agents" ||
    typeFilter === "commands";
  const hubSection: "all" | "recipes" | "toolkits" =
    typeFilter === "recipes" ? "recipes" : typeFilter === "toolkits" ? "toolkits" : "all";
  const skillKind: "all" | ipc.LibraryKind =
    typeFilter === "skills" || typeFilter === "agents" || typeFilter === "commands"
      ? typeFilter
      : "all";

  return (
    <div>
      {/* At-a-glance status bar: what connected AIs see upfront vs. load on demand */}
      <div className="ui-card px-3 py-2 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ background: "var(--bg-side)" }}>
        <span className="font-semibold inline-flex items-center gap-1">
          <Icon name="pin" size={12} filled />
          Active upfront ({stats.activeTotal})
        </span>
        <span style={dim}>·</span>
        <span style={dim}>
          On demand: <strong>{stats.skillsCount}</strong> skills · <strong>{stats.agentsCount}</strong> agents · <strong>{stats.commandsCount}</strong> commands · <strong>{stats.toolkitsCount}</strong> toolkits ({stats.subitemsCount.toLocaleString()} sub-items)
        </span>
      </div>

      {err && <div role="alert" className="mb-3 p-2.5 rounded text-sm error-box">{err}</div>}

      {/* Unified Search + Single Zero-Friction Intake + Organize */}
      <div className="flex flex-wrap items-center gap-2 mb-2.5">
        <input
          className={field + " !w-auto flex-1 min-w-[13rem]"}
          style={border}
          aria-label="Search toolbox skills, commands, agents, recipes, and toolkits"
          placeholder="Search any skill, /command, agent, toolkit, or DESIGN.md…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          className={primary + " text-xs !py-1"}
          style={{ background: "var(--accent)" }}
          onClick={() => setIngestOpen((v) => !v)}
        >
          + Add repos / links / folder
        </button>
        {hubItems.length > 0 && (
          <>
            <button
              type="button"
              className={secondary + " text-xs !py-1"}
              style={border}
              disabled={reindexing}
              title="Refresh cached toolkit metadata & sub-items offline without altering stacks"
              onClick={() => void reindexFilesOnly()}
            >
              {reindexing ? "Re-indexing…" : "Re-index files"}
            </button>
            <button
              type="button"
              className={secondary + " text-xs !py-1"}
              style={border}
              disabled={aiBusy}
              title="Let AI organize unlocked toolkits into domains and synthesize cross-system Workflow Recipes"
              onClick={() => void runAiOrganize()}
            >
              {aiBusy ? "Planning with AI…" : "AI Organize & Recipes"}
            </button>
          </>
        )}
      </div>

      {/* Type filter pills */}
      <div className="flex flex-wrap items-center gap-1 mb-2.5 text-xs">
        {(
          [
            ["all", `All (${stats.totalAll})`],
            ["recipes", "Recipes"],
            ["toolkits", `Toolkits (${stats.toolkitsCount})`],
            ["skills", `Skills (${stats.skillsCount})`],
            ["agents", `Agents (${stats.agentsCount})`],
            ["commands", `Commands (${stats.commandsCount})`],
          ] as [ToolboxTypeFilter, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="px-2.5 py-1 rounded border"
            style={{
              ...border,
              background: typeFilter === id ? "var(--bg-hover)" : undefined,
              fontWeight: typeFilter === id ? 600 : 400,
            }}
            onClick={() => setTypeFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Unified Stack pill bar across BOTH Playbooks and Toolkits */}
      <div className="flex flex-wrap items-center gap-1.5 mb-3 pb-2.5 border-b text-xs" style={border} role="navigation" aria-label="Unified stacks">
        <button
          type="button"
          className="px-2.5 py-1 rounded-full border"
          style={{
            ...border,
            background: stackFilter === "all" ? "var(--accent-soft)" : undefined,
            color: stackFilter === "all" ? "var(--accent)" : "var(--fg-dim)",
            fontWeight: stackFilter === "all" ? 600 : 400,
          }}
          onClick={() => setStackFilter("all")}
        >
          All stacks ({stats.totalAll})
        </button>
        <button
          type="button"
          className="px-2.5 py-1 rounded-full border"
          style={{
            ...border,
            background: stackFilter === "active" ? "var(--accent-soft)" : undefined,
            color: stackFilter === "active" ? "var(--accent)" : "var(--fg-dim)",
            fontWeight: stackFilter === "active" ? 600 : 400,
          }}
          onClick={() => setStackFilter("active")}
        >
          <span className="inline-flex items-center gap-1">
            <Icon name="pin" size={11} filled />
            Active upfront ({stats.activeTotal})
          </span>
        </button>
        {stats.synthCount > 0 && (
          <button
            type="button"
            className="px-2.5 py-1 rounded-full border"
            style={{
              ...border,
              background: stackFilter === "synthesized" ? "var(--accent-soft)" : undefined,
              color: stackFilter === "synthesized" ? "var(--accent)" : "var(--fg-dim)",
              fontWeight: stackFilter === "synthesized" ? 600 : 400,
            }}
            onClick={() => setStackFilter("synthesized")}
          >
            <span className="inline-flex items-center gap-1">
              <Icon name="merge" size={11} />
              Synthesized ({stats.synthCount})
            </span>
          </button>
        )}
        {stacks.map((s) => {
          const active = stackFilter === s.stack;
          return (
            <button
              key={s.stack}
              type="button"
              className="px-2.5 py-1 rounded-full border"
              style={{
                ...border,
                background: active ? "var(--accent-soft)" : undefined,
                color: active ? "var(--accent)" : "var(--fg-dim)",
                fontWeight: active ? 600 : 400,
              }}
              onClick={() => setStackFilter(s.stack)}
            >
              {s.stack} ({s.total})
            </button>
          );
        })}
      </div>

      {/* Universal Drop-in Importer */}
      {ingestOpen && (
        <div className="ui-card p-3.5 mb-3 space-y-2.5" style={{ background: "var(--bg-side)" }}>
          <div className="flex items-center gap-2">
            <div className="font-semibold text-sm">Add Any Repository, Resource List, or Local Folder</div>
            <button type="button" className="ml-auto text-xs underline" style={dim} onClick={() => setIngestOpen(false)}>Close</button>
          </div>
          <p className="text-xs" style={dim}>
            Drop any GitHub link, pasted video description, or folder here. <strong>paperRock inspects every repo automatically</strong> — pure skill/command/agent collections are sorted straight into their matching stacks (UI, Data, Security, Backend…), while multi-file component libraries, specs, and CLI tools are cached as Toolkits.
          </p>
          <textarea
            className={field + " font-mono text-xs"}
            style={border}
            rows={5}
            placeholder={"Paste one or many URLs or folder paths…\nhttps://github.com/pbakaus/impeccable\nhttps://github.com/DavidHDev/react-bits"}
            value={rawSources}
            onChange={(e) => setRawSources(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={secondary + " text-xs !py-1"}
              style={border}
              onClick={async () => {
                const dir = await openDialog({ directory: true, title: "Choose repository or skill folder" });
                if (typeof dir === "string" && dir) {
                  setRawSources(dir);
                }
              }}
            >
              Browse local folder…
            </button>
            <button
              type="button"
              className={primary + " text-xs !py-1 ml-auto"}
              style={{ background: "var(--accent)" }}
              disabled={ingestBusy}
              onClick={() => void runSmartIngest()}
            >
              {ingestBusy ? "Inspecting & classifying…" : "Analyze & add to Toolbox"}
            </button>
          </div>
        </div>
      )}

      {/* Smart Intake Summary Receipt */}
      {ingestSummary && (ingestSummary.sources.length > 0 || ingestSummary.failed.length > 0) && (
        <div className="ui-card p-3 mb-3 space-y-2 text-xs" style={{ background: "var(--bg-side)", borderColor: "var(--accent)" }}>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm">Smart Intake Summary</span>
            <span style={dim}>{ingestSummary.recipes_count} workflow recipe(s) ready</span>
            <button type="button" className="ml-auto underline" style={dim} onClick={() => setIngestSummary(null)}>Dismiss</button>
          </div>
          {ingestSummary.sources.map((src) => {
            const byStack = summarizePlaybooksByStack(src.imported_playbooks);
            return (
              <div key={src.source} className="rounded border p-2.5 space-y-1.5" style={{ ...border, background: "var(--bg)" }}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="px-1.5 py-0.5 rounded font-medium"
                    style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                  >
                    {src.route === "playbooks" ? "Playbooks" : `Toolkit · ${src.stack}`}
                  </span>
                  <span className="font-mono font-medium truncate">{src.source}</span>
                  <span style={dim}>— {src.reason}</span>
                </div>

                {src.route === "playbooks" && byStack.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span style={dim}>Auto-sorted into:</span>
                    {byStack.map((b) => (
                      <button
                        key={b.stack}
                        type="button"
                        className="px-1.5 py-0.5 rounded border hover:bg-[var(--bg-hover)]"
                        style={border}
                        onClick={() => {
                          setStackFilter(b.stack);
                          setTypeFilter("all");
                        }}
                      >
                        {b.stack} ({b.count})
                      </button>
                    ))}
                  </div>
                )}

                {src.imported_playbooks.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {src.imported_playbooks.slice(0, 12).map((p) => (
                      <button
                        key={`${p.kind}:${p.name}`}
                        type="button"
                        className="px-1.5 py-0.5 rounded font-mono text-[11px] hover:underline"
                        style={{ background: "var(--bg-hover)", color: "var(--accent)" }}
                        onClick={() => {
                          setLocalFocusHub(null);
                          setLocalFocusSkill(p.name);
                          setTypeFilter(p.kind);
                          setStackFilter("all");
                        }}
                      >
                        {kindLabel(p.kind).toLowerCase()}: {p.name}
                      </button>
                    ))}
                    {src.imported_playbooks.length > 12 && (
                      <span style={dim}>+{src.imported_playbooks.length - 12} more</span>
                    )}
                  </div>
                )}

                {src.toolkit_slug && (
                  <div>
                    <button
                      type="button"
                      className="font-mono underline text-[11px]"
                      style={{ color: "var(--accent)" }}
                      onClick={() => {
                        setLocalFocusSkill(null);
                        setLocalFocusHub(src.toolkit_slug);
                        setTypeFilter("toolkits");
                        setStackFilter(src.stack);
                      }}
                    >
                      Open toolkit card ({src.toolkit_slug})
                    </button>
                  </div>
                )}

                {src.skipped_duplicates > 0 && (
                  <div style={dim}>Skipped {src.skipped_duplicates} duplicate/unchanged item(s).</div>
                )}
                {src.flagged_safety.length > 0 && (
                  <div className="error-box rounded p-1.5">
                    Safety warnings: {src.flagged_safety.join(" · ")}
                  </div>
                )}
              </div>
            );
          })}
          {ingestSummary.failed.length > 0 && (
            <div className="rounded border p-2 error-box space-y-0.5">
              <div className="font-semibold">Some links could not be imported:</div>
              <ul className="pl-4 list-disc">
                {ingestSummary.failed.map((f, i) => (
                  <li key={`${f.source}-${i}`}>
                    {f.source ? <span className="font-mono font-semibold">{f.source}: </span> : null}
                    {f.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* AI Organization & Recipe Preview/Approve Panel */}
      {aiProposal && (aiProposal.stack_changes.length > 0 || aiProposal.recipes.length > 0) && (
        <div className="ui-card p-3 mb-3 space-y-2.5 text-xs" style={{ background: "var(--bg-side)", borderColor: "var(--accent)" }}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-sm">AI Organization &amp; Recipe Proposal</span>
            <span className="px-1.5 py-0.5 rounded font-mono text-[11px]" style={{ background: "var(--bg-hover)", color: "var(--fg-dim)" }}>
              {aiProposal.provider} · {aiProposal.model}
            </span>
            <button type="button" className="ml-auto underline" style={dim} onClick={() => setAiProposal(null)}>Dismiss</button>
          </div>

          {aiProposal.stack_changes.length > 0 && (
            <div className="space-y-1">
              <div className="font-medium" style={dim}>Unlocked stack &amp; role updates ({aiProposal.stack_changes.length})</div>
              {aiProposal.stack_changes.map((ch) => (
                <label key={ch.slug} className="flex items-start gap-2 rounded border p-2 cursor-pointer" style={{ ...border, background: "var(--bg)" }}>
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={!!selectedStackSlugs[ch.slug]}
                    onChange={(e) => setSelectedStackSlugs((prev) => ({ ...prev, [ch.slug]: e.target.checked }))}
                  />
                  <span className="flex-1">
                    <span className="font-mono font-medium">{ch.slug}</span>:{" "}
                    <span style={dim}>{ch.current_stack}</span> →{" "}
                    <strong style={{ color: "var(--accent)" }}>{ch.proposed_stack}</strong>
                    {ch.proposed_role ? <span> [{ch.proposed_role}]</span> : null}
                    {ch.reason ? <span className="block text-[11px]" style={dim}>{ch.reason}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          )}

          {aiProposal.recipes.length > 0 && (
            <div className="space-y-1">
              <div className="font-medium" style={dim}>Suggested Workflow Recipes ({aiProposal.recipes.length})</div>
              {aiProposal.recipes.map((rec) => (
                <label key={rec.slug} className="flex items-start gap-2 rounded border p-2 cursor-pointer" style={{ ...border, background: "var(--bg)" }}>
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={!!selectedRecipeSlugs[rec.slug]}
                    onChange={(e) => setSelectedRecipeSlugs((prev) => ({ ...prev, [rec.slug]: e.target.checked }))}
                  />
                  <span className="flex-1">
                    <strong>{rec.name}</strong> <span className="font-mono" style={dim}>({rec.slug} · {rec.stack})</span>
                    <span className="block text-[11px]" style={dim}>{rec.description}</span>
                    <span className="block text-[11px] font-mono mt-0.5" style={{ color: "var(--accent)" }}>
                      {rec.steps.map((s) => (s.role ? `[${s.role}] ${s.resource}` : s.resource)).join(" → ")}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              className={primary + " text-xs !py-1"}
              style={{ background: "var(--accent)" }}
              disabled={aiApplying}
              onClick={() => void applyAiOrganize()}
            >
              {aiApplying ? "Applying…" : "Apply selected"}
            </button>
            <button type="button" className="text-xs px-2 py-1" onClick={() => setAiProposal(null)}>Cancel</button>
          </div>
        </div>
      )}

      {showHub && (
        <HubView
          savedMemories={savedMemories}
          libraryItems={libraryItems}
          focusSlug={effectiveFocusHub}
          embedded
          externalQuery={query}
          externalStack={stackFilter}
          externalSection={hubSection}
          refreshVersion={refreshVersion}
          onOpenMemory={onOpenMemory}
          onOpenSkill={(name) => {
            setLocalFocusHub(null);
            setLocalFocusSkill(name);
            setTypeFilter("all");
            setStackFilter("all");
            setQuery("");
          }}
          onJumpToToolkit={(slug) => {
            setLocalFocusSkill(null);
            setLocalFocusHub(slug);
            setStackFilter("all");
            setQuery("");
            if (typeFilter === "recipes") setTypeFilter("all");
          }}
          onChanged={bumpRefresh}
          onToast={onToast}
        />
      )}

      {showSkills && (
        <div className={showHub ? "mt-4 pt-3 border-t" : ""} style={showHub ? border : undefined}>
          <SkillsView
            savedMemories={savedMemories}
            focusName={effectiveFocusSkill}
            embedded
            externalQuery={query}
            externalCategory={stackFilter}
            externalKind={skillKind}
            refreshVersion={refreshVersion}
            onOpenMemory={onOpenMemory}
            onMemoriesChanged={bumpRefresh}
            onToast={onToast}
          />
        </div>
      )}
    </div>
  );
}
