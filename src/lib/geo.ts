/** Reading the phone's location once, with clear reasons when it can't. */

export type GeoFix = { lat: number; lng: number; accuracy: number };
export type GeoFail = "denied" | "unavailable" | "timeout" | "unsupported";
export type GeoResult = { ok: true; fix: GeoFix } | { ok: false; reason: GeoFail };

function once(opts: PositionOptions): Promise<GeoResult> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ ok: true, fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) } }),
      (e) => resolve({ ok: false, reason: e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable" }),
      opts,
    );
  });
}

/**
 * GPS first; if that's slow or fails (indoors, poor signal), try again with
 * Wi-Fi / mobile-network positioning, which is less precise but quick.
 */
export async function getLocation(o: { timeoutMs?: number; maxAgeMs?: number } = {}): Promise<GeoResult> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return { ok: false, reason: "unsupported" };
  const first = await once({ enableHighAccuracy: true, timeout: o.timeoutMs ?? 12000, maximumAge: o.maxAgeMs ?? 30000 });
  if (first.ok || first.reason === "denied") return first;
  const second = await once({ enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
  return second.ok ? second : first;
}

const isIos = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);

/** What went wrong, and what to do about it, in plain words for this phone. */
export function locationHelp(reason: GeoFail): string {
  if (reason === "denied")
    return isIos()
      ? "Location is blocked for this app. On the iPhone: Settings → Privacy & Security → Location Services → Safari Websites (or your browser) → While Using the App, then try again."
      : "Location is blocked for this app. In Chrome tap the icon left of the web address → Permissions → Location → Allow (or Settings → Apps → Chrome → Permissions → Location → Allow), then try again.";
  if (reason === "unavailable")
    return isIos()
      ? "The phone couldn't find where it is. Check Location Services is on (Settings → Privacy & Security), then try again."
      : "The phone couldn't find where it is. Check Location is switched on (swipe down from the top of the screen), then try again.";
  if (reason === "timeout") return "Finding your location took too long — try again near a window or outside.";
  return "This device can't give its location.";
}
