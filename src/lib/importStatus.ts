// How a scanned skill/agent/command relates to the library (computed in Rust `skills_engine::import_status`),
// and which of them a rescan should put in front of the user.

export type ImportStatus = "new" | "duplicate" | "up-to-date" | "update" | "edited" | "conflict" | "changed" | "clash";

export interface StatusLike {
  status?: string;
  already_in_vault: boolean;
  changed_from_vault: boolean;
  safety_flags: string[];
  duplicate_of?: string;
  existing_source?: string;
}

/** Status with a fallback for results from an older backend that only sent the two booleans. */
export function statusOf(c: StatusLike): ImportStatus {
  if (c.status) return c.status as ImportStatus;
  if (!c.already_in_vault) return "new";
  return c.changed_from_vault ? "changed" : "up-to-date";
}

export type ImportView = "attention" | "new" | "updates" | "known" | "duplicates" | "all";

/** Things a rescan should highlight: new entries, upstream changes, and name/edit conflicts. */
const ATTENTION: ImportStatus[] = ["new", "update", "conflict", "changed", "clash"];

export function inView(c: StatusLike, view: ImportView): boolean {
  const s = statusOf(c);
  switch (view) {
    case "attention":
      return ATTENTION.includes(s);
    case "new":
      return s === "new";
    case "updates":
      return s === "update" || s === "conflict" || s === "changed" || s === "clash";
    case "known":
      return s === "up-to-date" || s === "edited";
    case "duplicates":
      return s === "duplicate";
    case "all":
      return true;
  }
}

/** Ticked by default: clean entries that are new, or safe updates (library copy untouched since import). */
export function selectedByDefault(c: StatusLike): boolean {
  const s = statusOf(c);
  return c.safety_flags.length === 0 && (s === "new" || s === "update");
}

export function counts(items: StatusLike[]): Record<ImportView, number> {
  const views: ImportView[] = ["attention", "new", "updates", "known", "duplicates", "all"];
  return Object.fromEntries(views.map((v) => [v, items.filter((c) => inView(c, v)).length])) as Record<ImportView, number>;
}

export type Tone = "success" | "accent" | "warn" | "dim";

/** Badge text, tone and a longer explanation for the tooltip. */
export function statusBadge(c: StatusLike, shortSource: (s: string) => string = (s) => s): { label: string; tone: Tone; hint: string } {
  switch (statusOf(c)) {
    case "new":
      return { label: "New", tone: "success", hint: "Not in your library yet." };
    case "update":
      return { label: "Update available", tone: "accent", hint: "Changed at the source; your copy is unchanged since import, so taking it loses nothing." };
    case "conflict":
      return { label: "Changed on both sides", tone: "warn", hint: "Changed at the source and edited by you. Importing replaces your edits." };
    case "changed":
      return { label: "Differs from your copy", tone: "warn", hint: "Imported before change tracking existed, so it is unknown which side changed. Importing replaces your copy." };
    case "clash":
      return c.existing_source
        ? { label: `Name taken (${shortSource(c.existing_source)})`, tone: "warn", hint: `Your library already has an entry with this name from ${c.existing_source}. Importing replaces it.` }
        : { label: "Name taken by your own", tone: "warn", hint: "You wrote or synthesized an entry with this name. Importing replaces it." };
    case "up-to-date":
      return { label: "Already in library", tone: "dim", hint: "Identical to your copy." };
    case "edited":
      return { label: "You edited it", tone: "dim", hint: "Unchanged at the source; your edits are kept." };
    case "duplicate":
      return { label: `Same as ${c.duplicate_of || "another entry"}`, tone: "dim", hint: `The same instructions are already in your library (or earlier in this scan) as "${c.duplicate_of}".` };
  }
}
