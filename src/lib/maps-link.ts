import "server-only";
import { isShortMapsLink, parseMapsLocation } from "@/lib/attendance";

/** Only Google's own addresses are ever opened (never anything else someone pastes). */
const ALLOWED = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|(?:www\.|maps\.|consent\.)?google\.[a-z.]{2,8})$/i;

/**
 * Opens a Google Maps short link (maps.app.goo.gl/…) and finds the place:
 * follows Google's redirects (max 6) and reads the position from the address,
 * or from the page if the address doesn't have it.
 */
export async function resolveShortMapsLink(link: string, fetcher: typeof fetch = fetch): Promise<{ lat: number; lng: number } | null> {
  if (!isShortMapsLink(link)) return null;
  let url = link.trim();
  for (let hop = 0; hop < 6; hop++) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!ALLOWED.test(u.hostname)) return null;
    const found = parseMapsLocation(url);
    if (found) return found;
    const res = await fetcher(u.toString(), {
      redirect: "manual",
      headers: { "user-agent": "Mozilla/5.0 (compatible; OrionProjects/1.0)", "accept-language": "en" },
      signal: AbortSignal.timeout(8000),
    });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, u).toString();
      continue;
    }
    if (!res.ok) return null;
    // Last resort: the position is often in the page itself.
    const html = (await res.text()).slice(0, 2_000_000);
    const inPage =
      /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/.exec(html) ??
      /@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/.exec(html) ??
      /center=(-?\d{1,2}\.\d+)%2C(-?\d{1,3}\.\d+)/.exec(html);
    return inPage ? parseMapsLocation(`${inPage[1]}, ${inPage[2]}`) : null;
  }
  return null;
}
