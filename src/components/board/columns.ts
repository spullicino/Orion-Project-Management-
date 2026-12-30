import type { BuiltinColumn } from "@/types/board";

/**
 * Desktop Board column sizes. The Task column takes what's left (long titles
 * get "…" instead of pushing the other columns off-screen), but never less
 * than TASK_MIN. Progress ends 930px from the left, so it's in view from a
 * 1280px screen with the menu open; all built-in columns fit from ~1050px of
 * room (1440px screens). Custom columns after them scroll, with the Task column pinned.
 */
export const BUILTIN_META: Record<BuiltinColumn, { label: string; width: number }> = {
  status: { label: "Status", width: 140 },
  owners: { label: "Owners", width: 110 },
  priority: { label: "Priority", width: 120 },
  start_date: { label: "Start", width: 100 },
  due_date: { label: "Due", width: 100 },
  progress: { label: "Progress", width: 140 },
  dependencies: { label: "Waiting for", width: 120 },
};
export const TASK_MIN = 220;
export const CUSTOM_WIDTH = 150;

export function boardColumns(hidden: readonly string[], customCount: number) {
  const builtins = (Object.keys(BUILTIN_META) as BuiltinColumn[]).filter((c) => !hidden.includes(c));
  const fixed = builtins.reduce((n, c) => n + BUILTIN_META[c].width, 0) + customCount * CUSTOM_WIDTH;
  return {
    builtins,
    template: [`minmax(${TASK_MIN}px,1fr)`, ...builtins.map((c) => `${BUILTIN_META[c].width}px`), ...Array.from({ length: customCount }, () => `${CUSTOM_WIDTH}px`)].join(" "),
    /** The table is never narrower than this; wider screens give the room to the Task column. */
    minWidth: TASK_MIN + fixed,
  };
}

/** Where a column ends (px from the table's left edge), at the table's narrowest; null if hidden. */
export function columnEnd(hidden: readonly string[], column: BuiltinColumn): number | null {
  const { builtins } = boardColumns(hidden, 0);
  const at = builtins.indexOf(column);
  if (at === -1) return null;
  return TASK_MIN + builtins.slice(0, at + 1).reduce((n, c) => n + BUILTIN_META[c].width, 0);
}
