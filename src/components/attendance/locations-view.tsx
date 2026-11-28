"use client";

import { Crosshair, ExternalLink, Loader2, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { deleteLocation, readMapsLink, saveLocation } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { isShortMapsLink, mapLink, parseMapsLocation } from "@/lib/attendance";
import type { TaLocation } from "@/lib/data/attendance";

type Project = { id: string; name: string };
const RADII = [50, 100, 150, 250, 500, 1000];
/** Malta and Gozo (roughly). Locations outside get a warning, in case a link was read wrongly. */
const inMalta = (p: { lat: number; lng: number }) => p.lat >= 35.75 && p.lat <= 36.1 && p.lng >= 14.15 && p.lng <= 14.6;

/** Managers: places where punches count as "on site" (office, project sites…). */
export function LocationsView({ locations, projects }: { locations: TaLocation[]; projects: Project[] }) {
  const [editing, setEditing] = useState<TaLocation | "new" | null>(null);
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing("new")}>
          <Plus aria-hidden /> Add a work location
        </Button>
      </div>
      {locations.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
          No work locations yet. Add the office and your sites — until then every punch shows as “not at a work location”.
        </p>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {locations.map((l) => (
            <li key={l.id}>
              <Card className={l.active ? "" : "opacity-60"}>
                <CardContent className="flex items-start gap-3 p-4">
                  <MapPin className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{l.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      Within {l.radius_m >= 1000 ? `${l.radius_m / 1000} km` : `${l.radius_m} m`}
                      {l.project_id && projectName.get(l.project_id) ? ` · ${projectName.get(l.project_id)}` : ""}
                      {!l.active && " · switched off"}
                      {!inMalta(l) && <span className="text-amber-700 dark:text-amber-300"> · outside Malta — check it</span>}
                    </span>
                    <a href={mapLink(l.lat, l.lng)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-1 text-sm text-primary hover:underline">
                      See on map <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  </span>
                  <Button variant="ghost" size="icon" aria-label={`Edit ${l.name}`} onClick={() => setEditing(l)}>
                    <Pencil aria-hidden />
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {editing && <LocationDialog location={editing === "new" ? null : editing} projects={projects} onClose={() => setEditing(null)} />}
    </div>
  );
}

function LocationDialog({ location, projects, onClose }: { location: TaLocation | null; projects: Project[]; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(location?.name ?? "");
  const [coords, setCoords] = useState(location ? `${location.lat}, ${location.lng}` : "");
  const [radius, setRadius] = useState(location?.radius_m ?? 150);
  const [project, setProject] = useState(location?.project_id ?? "");
  const [active, setActive] = useState(location?.active ?? true);
  const [busy, setBusy] = useState<null | "gps" | "link" | "save" | "delete">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const parsed = parseMapsLocation(coords);
  const shortLink = !parsed && isShortMapsLink(coords);

  // A Google Maps link becomes plain numbers (short share links are opened on the server).
  const applyText = async (text: string) => {
    setCoords(text);
    const direct = parseMapsLocation(text);
    if (direct && /^https?:/i.test(text.trim())) {
      setCoords(`${direct.lat}, ${direct.lng}`);
      toast.success("Location read from the Google Maps link");
      return;
    }
    if (direct || !isShortMapsLink(text)) return;
    setBusy("link");
    const res = await readMapsLink(text.trim());
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    setCoords(`${res.data!.lat}, ${res.data!.lng}`);
    toast.success("Location read from the Google Maps link");
  };

  const here = () => {
    if (!navigator.geolocation) return void toast.error("This device can't give its location.");
    setBusy("gps");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(null);
        setCoords(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
        toast.success(`Location set (accurate to about ${Math.round(p.coords.accuracy)} m)`);
      },
      () => {
        setBusy(null);
        toast.error("Couldn't get your location — allow location for this site, or paste the coordinates from Google Maps.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={location ? "Edit work location" : "Add a work location"} description="Punches within the distance count as “on site”.">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!parsed) return void toast.error("Set the location: tap “Use my current location”, or paste a Google Maps link or the numbers.");
            setBusy("save");
            if (busy === "link") return;
            const res = await saveLocation({ id: location?.id, name, lat: parsed.lat, lng: parsed.lng, radius_m: radius, project_id: project || null, active });
            setBusy(null);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            onClose();
            router.refresh();
          }}
        >
          <FormField id="loc-name" label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Head office, Mosta site" required />
          </FormField>
          <div className="grid gap-2">
            <FormField
              id="loc-coords"
              label="Location"
              hint="Paste a Google Maps link (Share → Copy link) or the numbers (press and hold the spot in Google Maps) — or stand there and tap the button."
            >
              <Input value={coords} onChange={(e) => void applyText(e.target.value)} placeholder="Google Maps link, or 35.8989, 14.5146" autoComplete="off" />
            </FormField>
            <Button type="button" variant="outline" onClick={here} disabled={busy === "gps"}>
              {busy === "gps" ? <Loader2 className="animate-spin" aria-hidden /> : <Crosshair aria-hidden />} Use my current location
            </Button>
            {busy === "link" && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Reading the Google Maps link…
              </p>
            )}
            {coords && !parsed && !shortLink && busy !== "link" && (
              <p className="text-sm text-destructive">That doesn&apos;t look like a location. Paste a Google Maps link, or numbers like 35.8989, 14.5146.</p>
            )}
            {parsed && !inMalta(parsed) && (
              <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm">
                This spot is <b>outside Malta</b>. If that&apos;s not right, check it on the map — or in Google Maps press and hold the exact spot and paste the numbers.
              </p>
            )}
            {parsed && (
              <a href={mapLink(parsed.lat, parsed.lng)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                Check it on the map <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
          </div>
          <FormField id="loc-radius" label="Counts as on site within">
            <NativeSelect value={String(radius)} onChange={(e) => setRadius(Number(e.target.value))}>
              {[...new Set([...RADII, radius])].sort((a, b) => a - b).map((r) => (
                <option key={r} value={r}>
                  {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {projects.length > 0 && (
            <FormField id="loc-project" label="Project (optional)">
              <NativeSelect value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">— None —</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">
            In use (switch off when the site is finished)
            <Switch checked={active} onCheckedChange={setActive} aria-label="In use" />
          </label>
          <div className="flex flex-wrap justify-between gap-2">
            {location ? (
              confirmDelete ? (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={!!busy}
                  onClick={async () => {
                    setBusy("delete");
                    const res = await deleteLocation(location.id);
                    setBusy(null);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success("Deleted — past punches keep its name");
                    onClose();
                    router.refresh();
                  }}
                >
                  Yes, delete it
                </Button>
              ) : (
                <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden /> Delete
                </Button>
              )
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!!busy}>
              {busy === "save" && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
