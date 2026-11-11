import { useEffect, useState, type ReactNode } from "react";
import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { healthIssueCount, healthSections } from "../lib/memory";

const dim = { color: "var(--fg-dim)" } as const;

/** What in the vault needs tidying: duplicates, expired, stale, low-confidence and unused memories. */
export function HealthView({ saved, renderCard }: { saved: ipc.Memory[]; renderCard: (m: ipc.Memory) => ReactNode }) {
  const [health, setHealth] = useState<ipc.MemoryHealth | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    // recheck whenever the memories change (after a confirm, edit or forget)
    ipc.memoryHealth().then(setHealth).catch((e) => setErr(friendlyError(e)));
  }, [saved]);

  if (err) return <div className="p-2 rounded text-sm error-box">{err}</div>;
  if (!health) return <p className="text-sm" style={dim}>Checking…</p>;
  const sections = healthSections(health);

  return (
    <>
      <p className="text-xs mb-3" style={dim}>
        {health.total} memories checked. {healthIssueCount(health) === 0 ? "Nothing needs attention." : `${healthIssueCount(health)} to look at.`}
      </p>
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
