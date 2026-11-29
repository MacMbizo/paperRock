export const DEFAULT_SIDEBAR_WIDTH = 256;
export const DEFAULT_SPLIT_RATIO = 0.48;

const STORAGE_KEY = "paperrock.layout.v1";

export interface LayoutState {
  sidebarOpen: boolean;
  sidebarWidth: number;
  splitRatio: number;
  notesEnabled: boolean;
}

export const clampSidebarWidth = (px: number): number =>
  Number.isFinite(px) ? Math.round(Math.min(420, Math.max(200, px))) : DEFAULT_SIDEBAR_WIDTH;

export const clampSplitRatio = (ratio: number): number =>
  Number.isFinite(ratio) ? Math.round(Math.min(0.7, Math.max(0.25, ratio)) * 1000) / 1000 : DEFAULT_SPLIT_RATIO;

export function loadLayout(): LayoutState {
  const fallback: LayoutState = {
    sidebarOpen: true,
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    splitRatio: DEFAULT_SPLIT_RATIO,
    notesEnabled: false,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const o = JSON.parse(raw) as Record<string, unknown>;
    return {
      sidebarOpen: typeof o.sidebarOpen === "boolean" ? o.sidebarOpen : true,
      sidebarWidth: typeof o.sidebarWidth === "number" ? clampSidebarWidth(o.sidebarWidth) : DEFAULT_SIDEBAR_WIDTH,
      splitRatio: typeof o.splitRatio === "number" ? clampSplitRatio(o.splitRatio) : DEFAULT_SPLIT_RATIO,
      notesEnabled: typeof o.notesEnabled === "boolean" ? o.notesEnabled : false,
    };
  } catch {
    return fallback;
  }
}

export function saveLayout(layout: LayoutState): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        sidebarOpen: layout.sidebarOpen,
        sidebarWidth: clampSidebarWidth(layout.sidebarWidth),
        splitRatio: clampSplitRatio(layout.splitRatio),
        notesEnabled: layout.notesEnabled,
      }),
    );
  } catch {
    // storage unavailable
  }
}
