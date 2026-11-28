import "server-only";
import { isShortMapsLink, parseMapsLocation } from "@/lib/attendance";

/** Only Google's own addresses are ever opened (never anything else someone pastes). */
const ALLOWED = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|(?:www\.|maps\.|consent\.)?google\.[a-z.]{2,8})$/i;

/**
 * Opens a Google Maps short link (maps.app.goo.gl/…) and finds the place:
 * follows Google's redirects (max 6) and reads the position from the address.
 * null when the address has no position (then the person copies the numbers).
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
    // No position in the link itself. Don't guess from Google's page: it can be
    // centred on the server's own country rather than the pin.
    return null;
  }
  return null;
}
