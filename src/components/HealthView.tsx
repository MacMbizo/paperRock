import { useEffect, useState, type ReactNode } from "react";
import { askConfirm } from "../lib/dialogs";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { formatOrigin, healthIssueCount, healthSections, memoryTitle } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;
const border = { borderColor: "var(--border)" } as const;
const secondary = "px-2.5 py-1 rounded border text-xs";

/** What in the vault needs tidying: contradictions, duplicates, expired, stale, low-confidence and unused memories. */
export function HealthView({
  saved,
  onChanged,
  onToast,
  renderCard,
}: {
  saved: ipc.Memory[];
  onChanged: () => void;
  onToast: (t?: { text: string }) => void;
  renderCard: (m: ipc.Memory) => ReactNode;
}) {
  const [health, setHealth] = useState<ipc.MemoryHealth | null>(null);
  const [err, setErr] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    // recheck whenever the memories change (after a confirm, edit, supersede or forget)
    ipc
      .memoryHealth()
      .then((h) => {
        if (!live) return;
        setHealth(h);
        setErr("");
      })
      .catch((e) => {
        if (live) setErr(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [saved]);

  if (err) return <div className="p-2 rounded text-sm error-box">{err}</div>;
  if (!health) return <p className="text-sm" style={dim}>Checking…</p>;
  const sections = healthSections(health);
  const totalIssues = healthIssueCount(health);
  const conflicts = health.conflicts ?? [];

  const resolveConflict = async (keep: ipc.Memory, replace: ipc.Memory, pairKey: string) => {
    const ok = await askConfirm({
      title: `Keep "${memoryTitle(keep)}" and archive "${memoryTitle(replace)}"?`,
      message:
        "Linked skills from the archived memory will be merged into the kept one, and the archived entry moves to your vault's _trash folder.",
      confirmLabel: "Supersede",
    });
    if (!ok) return;
    setBusyKey(pairKey);
    setErr("");
    try {
      await ipc.memorySupersede(keep.slug, replace.slug);
      onToast({ text: `Kept "${memoryTitle(keep)}" and archived "${memoryTitle(replace)}".` });
      onChanged();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <>
      <p className="text-xs mb-3" style={dim}>
        {health.total} memories checked. {totalIssues === 0 ? "Nothing needs attention." : `${totalIssues} to look at.`}
      </p>

      {conflicts.length > 0 && (
        <div className="mb-4 space-y-2.5">
          <div>
            <h3 className="text-xs font-semibold uppercase" style={{ color: "var(--warn)" }}>
              Potential contradictions ({conflicts.length})
            </h3>
            <p className="text-xs mt-0.5" style={dim}>
              Saved preferences, lessons, or decisions that appear to pull in opposite directions. Keep the current truth and archive the superseded entry.
            </p>
          </div>
          {conflicts.map((c) => {
            const pairKey = `${c.a.slug}:${c.b.slug}`;
            const busy = busyKey === pairKey;
            return (
              <div key={pairKey} className="ui-card p-3 space-y-2.5" style={{ borderLeft: "3px solid var(--warn)" }}>
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className="px-1.5 py-0.5 rounded font-medium"
                    style={{ background: "var(--warn-bg, rgba(234,179,8,0.14))", color: "var(--warn)" }}
                  >
                    Conflict: {c.reason}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                  {[
                    { keep: c.a, other: c.b, label: "Keep left (archive right)" },
                    { keep: c.b, other: c.a, label: "Keep right (archive left)" },
                  ].map((side) => (
                    <div
                      key={side.keep.slug}
                      className="rounded border p-2.5 flex flex-col justify-between gap-2"
                      style={{ ...border, background: "var(--bg-side)" }}
                    >
                      <div className="space-y-1">
                        <div className="font-semibold text-sm">{memoryTitle(side.keep)}</div>
                        <div style={dim}>
                          {side.keep.scope || "global"}
                          {side.keep.origin ? ` · via ${formatOrigin(side.keep.origin)}` : ""}
                          {side.keep.last_confirmed ? ` · confirmed ${side.keep.last_confirmed}` : ""}
                        </div>
                        <div className="whitespace-pre-wrap" style={dim}>
                          {side.keep.body}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={secondary + " self-start hover:bg-[var(--bg-hover)] disabled:opacity-50"}
                        style={border}
                        disabled={busy}
                        onClick={() => void resolveConflict(side.keep, side.other, pairKey)}
                      >
                        {busy ? "Resolving…" : side.label}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {sections.map((s) => (
        <div key={s.key} className="mb-4">
          <h3 className="text-xs font-semibold uppercase" style={dim}>{s.title} ({s.items.length})</h3>
          <p className="text-xs mb-2" style={dim}>{s.hint}</p>
          {s.items.map((m, i) => <div key={`${s.key}-${m.slug}-${i}`}>{renderCard(m)}</div>)}
        </div>
      ))}
    </>
  );
}
