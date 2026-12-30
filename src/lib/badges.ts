/** Badge helpers shared by the server loader (lib/data/badges.ts) and the menu. */

/**
 * The menu's next counts: a proven number replaces the old one; an unknown
 * keeps what is already shown. (A count only drops to 0 when the server
 * proves 0.)
 */
export function mergeBadges<T extends Record<string, number | boolean>>(shown: T, next: { [K in keyof T]?: T[K] | null }): T {
  const out = { ...shown };
  for (const k of Object.keys(shown) as (keyof T)[]) {
    const v = next[k];
    if (v !== null && v !== undefined) out[k] = v as T[keyof T];
  }
  return out;
}

const KEY = "orion-badges";
type Memory = Record<string, number | boolean>;

/**
 * Last proven counts for this browser tab (sessionStorage, per person), so a hard
 * reload while the server can't prove a count shows the last known one instead
 * of nothing. Cleared with the tab; a proven number always replaces it.
 */
export function recallBadges(userId: string): Memory {
  try {
    const m = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { user?: string; counts?: Memory } | null;
    return m?.user === userId && m.counts ? m.counts : {};
  } catch {
    return {};
  }
}

export function rememberBadges(userId: string, counts: Memory) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ user: userId, counts: { ...recallBadges(userId), ...counts } }));
  } catch {
    // Private mode or storage full: badges still work, just without memory.
  }
}
