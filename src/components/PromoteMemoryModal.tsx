import { friendlyError } from "../lib/errors";
import * as ipc from "../lib/ipc";
import { useDialog } from "../lib/useDialog";
import { useStore } from "../store";
import { MemoryForm } from "./MemoryForm";
import { IconButton } from "./icons";

function deriveName(notePath: string, text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? "";
  const stem = notePath.split("/").pop()?.replace(/\.md$/i, "") ?? "note";
  const cleaned = firstLine.replace(/^[#>*\s-]+/, "").trim();
  const base = cleaned || stem;
  return base.length > 48 ? base.slice(0, 48).trim() : base;
}

function deriveDescription(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#>*\s-]+/, "").trim())
    .find((l) => l.length > 0) ?? "";
  return line.length > 140 ? `${line.slice(0, 137).trim()}…` : line;
}

/** Quick modal to promote a highlighted note snippet (or whole note) into a linked Agent memory. */
export function PromoteMemoryModal() {
  const draft = useStore((s) => s.promoteDraft);
  const workspace = useStore((s) => s.workspace);
  const closePromoteMemory = useStore((s) => s.closePromoteMemory);
  const refreshMemory = useStore((s) => s.refreshMemory);
  const bumpMemoryVersion = useStore((s) => s.bumpMemoryVersion);
  const pushToast = useStore((s) => s.pushToast);

  const dialog = useDialog<HTMLDivElement>(closePromoteMemory);
  if (!draft) return null;

  const projectName = workspace?.split(/[\\/]/).filter(Boolean).pop() ?? "";
  const scope = projectName ? `project:${projectName}` : "global";

  return (
    <div className="fixed inset-0 z-[65] flex items-start justify-center pt-16 overflow-y-auto" style={{ background: "rgba(0,0,0,0.4)" }} onMouseDown={closePromoteMemory}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Save as Agent memory"
        tabIndex={-1}
        className="w-[38rem] max-w-[94vw] mb-12 rounded-xl border p-4 shadow-2xl outline-none"
        style={{ background: "var(--bg)", borderColor: "var(--border)" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center mb-2">
          <h2 className="font-semibold text-base">Save to Agent memory</h2>
          <IconButton icon="x" size={14} label="Close" className="ml-auto !p-1" onClick={closePromoteMemory} />
        </div>
        <MemoryForm
          key={`${draft.notePath}:${draft.text.length}`}
          scope={scope}
          type="lesson"
          heading={`From ${draft.notePath.replace(/\.md$/i, "")}`}
          hint="Agents can recall this rule later, and this note stays linked below."
          initial={{
            name: deriveName(draft.notePath, draft.text),
            description: deriveDescription(draft.text),
            body: draft.text.trim(),
          }}
          onCancel={closePromoteMemory}
          onCreated={async (slug) => {
            try {
              await ipc.memoryLinkArtifact(slug, `note:${draft.notePath}`);
            } catch (e) {
              pushToast("error", `Saved memory, but could not link to note: ${friendlyError(e)}`);
            }
            await refreshMemory();
            bumpMemoryVersion();
            closePromoteMemory();
            pushToast("success", "Saved to Agent memory and linked to this note.");
          }}
        />
      </div>
    </div>
  );
}
