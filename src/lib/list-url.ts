/**
 * The URL a list was opened with, written the canonical way (sorted keys; a repeated key kept as
 * repeated so it never equals a clean URL). Compare with the list's own canonical URL and redirect when
 * they differ: ?type=bogus, ?type=, ?show=a&show=b or an unknown key all land on one clean address (14B).
 */
export function canonicalOf(base: string, sp: Record<string, string | string[] | undefined>) {
  const u = new URLSearchParams();
  for (const k of Object.keys(sp).sort()) {
    const v = sp[k];
    if (v === undefined) continue;
    for (const x of Array.isArray(v) ? v : [v]) u.append(k, x);
  }
  return u.size ? `${base}?${u}` : base;
}
