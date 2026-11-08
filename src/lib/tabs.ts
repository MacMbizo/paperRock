/** True when `path` is `root` itself or inside the folder `root` ("foo" does not contain "foobar.md"). */
export const isUnder = (path: string, root: string): boolean => path === root || path.startsWith(root + "/");

export const addTab = (tabs: string[], path: string): string[] => (tabs.includes(path) ? tabs : [...tabs, path]);

/**
 * Close a tab. If it was the active one, the next active tab is its right neighbour, else its left one, else none.
 * Closing an inactive tab never changes which note is active.
 */
export function closeTab(tabs: string[], path: string, active: string | null): { tabs: string[]; next: string | null } {
  const i = tabs.indexOf(path);
  if (i < 0) return { tabs, next: active };
  const rest = tabs.filter((t) => t !== path);
  if (active !== path) return { tabs: rest, next: active };
  return { tabs: rest, next: rest[i] ?? rest[i - 1] ?? null };
}

/** Drop every tab for a deleted note or folder. */
export const dropUnder = (tabs: string[], root: string): string[] => tabs.filter((t) => !isUnder(t, root));

export interface SavedTabs {
  tabs: string[];
  active: string | null;
}

/** Validate stored tabs against the notes that still exist. */
export function restoreTabs(saved: unknown, exists: (path: string) => boolean): SavedTabs {
  const o = typeof saved === "object" && saved !== null ? (saved as Record<string, unknown>) : {};
  const tabs = Array.isArray(o.tabs) ? o.tabs.filter((t): t is string => typeof t === "string" && exists(t)) : [];
  const unique = [...new Set(tabs)];
  const active = typeof o.active === "string" && unique.includes(o.active) ? o.active : (unique[0] ?? null);
  return { tabs: unique, active };
}

const key = (workspace: string) => `paperrock.tabs.${workspace}`;

/** Guarded: storage can be unavailable. */
export function loadSavedTabs(workspace: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key(workspace)) ?? "null");
  } catch {
    return null;
  }
}

export function saveTabs(workspace: string, value: SavedTabs): void {
  try {
    localStorage.setItem(key(workspace), JSON.stringify(value));
  } catch {
    /* not persisted */
  }
}
