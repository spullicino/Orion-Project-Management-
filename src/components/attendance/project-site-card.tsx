"use client";

import { Crosshair, ExternalLink, Loader2, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { readMapsLink, removeProjectSite, saveProjectSite } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { isShortMapsLink, mapLink, parseMapsLocation } from "@/lib/attendance";

type Site = { id: string; name: string; lat: number; lng: number; radius_m: number; active: boolean };
const RADII = [50, 100, 150, 250, 500, 1000];
const inMalta = (p: { lat: number; lng: number }) => p.lat >= 35.75 && p.lat <= 36.1 && p.lng >= 14.15 && p.lng <= 14.6;

/** Project Settings: where the site is, so Time & Attendance can check people punch in there. */
export function ProjectSiteCard({ projectId, sites }: { projectId: string; sites: Site[] }) {
  const router = useRouter();
  const site = sites[0] ?? null;
  const [coords, setCoords] = useState(site ? `${site.lat}, ${site.lng}` : "");
  const [radius, setRadius] = useState(site?.radius_m ?? 150);
  const [busy, setBusy] = useState<null | "gps" | "link" | "save" | "remove">(null);
  const parsed = parseMapsLocation(coords);
  const shortLink = !parsed && isShortMapsLink(coords);

  const applyText = async (text: string) => {
    setCoords(text);
    const direct = parseMapsLocation(text);
    if (direct && /^https?:/i.test(text.trim())) return void setCoords(`${direct.lat}, ${direct.lng}`);
    if (direct || !isShortMapsLink(text)) return;
    setBusy("link");
    const res = await readMapsLink(text.trim());
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    setCoords(`${res.data!.lat}, ${res.data!.lng}`);
    toast.success("Location read from the Google Maps link");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="size-5 text-primary" aria-hidden /> Site location
        </CardTitle>
        <CardDescription>
          Where the work is. When someone chooses this project as they punch in (Time &amp; Attendance), the app checks they&apos;re at this site.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!parsed) return void toast.error("Paste a Google Maps link or the numbers, or use your current location.");
            setBusy("save");
            const res = await saveProjectSite({ project_id: projectId, lat: parsed.lat, lng: parsed.lng, radius_m: radius });
            setBusy(null);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Site location saved");
            router.refresh();
          }}
        >
          <FormField id="site-coords" label="Location" hint="In Google Maps: Share → Copy link, and paste it here. Or the numbers (press and hold the spot), or stand there and use your location.">
            <Input value={coords} onChange={(e) => void applyText(e.target.value)} placeholder="Google Maps link, or 35.8989, 14.5146" autoComplete="off" />
          </FormField>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy === "gps"}
              onClick={() => {
                if (!navigator.geolocation) return void toast.error("This device can't give its location.");
                setBusy("gps");
                navigator.geolocation.getCurrentPosition(
                  (p) => {
                    setBusy(null);
                    setCoords(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
                  },
                  () => {
                    setBusy(null);
                    toast.error("Couldn't get your location.");
                  },
                  { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
                );
              }}
            >
              {busy === "gps" ? <Loader2 className="animate-spin" aria-hidden /> : <Crosshair aria-hidden />} Use my current location
            </Button>
            {parsed && (
              <a href={mapLink(parsed.lat, parsed.lng)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-1 text-sm text-primary hover:underline">
                Check it on the map <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
          </div>
          {busy === "link" && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Reading the Google Maps link…
            </p>
          )}
          {coords && !parsed && !shortLink && busy !== "link" && <p className="text-sm text-destructive">That doesn&apos;t look like a location.</p>}
          {parsed && !inMalta(parsed) && (
            <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm">
              This spot is <b>outside Malta</b> — check it on the map before saving.
            </p>
          )}
          <FormField id="site-radius" label="Counts as at the site within">
            <NativeSelect value={String(radius)} onChange={(e) => setRadius(Number(e.target.value))}>
              {[...new Set([...RADII, radius])].sort((a, b) => a - b).map((r) => (
                <option key={r} value={r}>
                  {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {sites.length > 1 && (
            <p className="text-sm text-muted-foreground">
              This project has {sites.length} site locations; this changes “{site!.name}”. The others are in Time &amp; Attendance → Work locations.
            </p>
          )}
          <div className="flex flex-wrap justify-between gap-2">
            {site ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("remove");
                  const res = await removeProjectSite(site.id, projectId);
                  setBusy(null);
                  if (!res.ok) return void toast.error(res.error);
                  setCoords("");
                  toast.success("Site location removed");
                  router.refresh();
                }}
              >
                Remove
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!!busy}>
              {busy === "save" && <Loader2 className="animate-spin" aria-hidden />} Save site location
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
