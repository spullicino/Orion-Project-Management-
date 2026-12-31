"use client";

import { BellRing, ChevronDown, Loader2, Monitor, Search, Send, Smartphone } from "lucide-react";
import { useState, useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";
import { savePrefs, sendTestNotification, type NotificationPrefs } from "@/app/(app)/notifications/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { PREF_GROUPS, PRESETS, groupSummary, highlightParts, levelOf, presetOf, presetTypes, searchSettings, setLevel, type Level, type PrefGroup } from "@/lib/notify-model";
import { cn } from "@/lib/utils";
import { PushProblemNote } from "./push-problem";
import { usePushDevice, type PushPermission } from "./use-push-device";

const PERMISSION_LABEL: Record<PushPermission, string> = { granted: "Allowed", denied: "Blocked", default: "Not asked yet", unsupported: "Not available in this browser" };
const DEFAULT_QUIET = { from: "22:00", to: "07:00" };

/** The searched words, highlighted. */
function Hl({ text, q }: { text: string; q: string }) {
  return (
    <>
      {highlightParts(text, q).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded bg-amber-200/70 px-0.5 text-foreground dark:bg-amber-500/40" data-hl>
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

export function NotificationSettings({
  initial,
  pushAvailable,
  emailAvailable = true,
  email = null,
}: {
  initial: NotificationPrefs;
  pushAvailable: boolean;
  /** The server can send email (SMTP set up). */
  emailAvailable?: boolean;
  /** Where the morning email goes. */
  email?: string | null;
}) {
  const [prefs, setPrefs] = useState(initial);
  const [pending, start] = useTransition();
  const save = (next: NotificationPrefs) => {
    setPrefs(next);
    start(async () => {
      const res = await savePrefs(next);
      if (!res.ok) toast.error(res.error);
    });
  };

  // "This phone" or "this computer" — the words match the device you're holding.
  const phone = useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(pointer: coarse)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(pointer: coarse)").matches,
    () => true,
  );
  const device = phone ? "this phone" : "this computer";
  const DeviceIcon = phone ? Smartphone : Monitor;
  const preset = presetOf(prefs.types);
  const [q, setQ] = useState("");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const found = searchSettings(q);
  const { parts, groups } = found;

  const { push, busy, enable: enablePush, disable: disablePush, problem, permission, testHere } = usePushDevice({
    onEnabled: () => !prefs.push_enabled && save({ ...prefs, push_enabled: true }),
  });
  // One plain status for this device.
  const status = !pushAvailable
    ? { word: "Not available yet", tone: "muted" }
    : push === "checking"
      ? { word: "Checking…", tone: "muted" }
      : push === "on"
        ? { word: "On", tone: "good" }
        : push === "denied"
          ? { word: "Blocked", tone: "bad" }
          : push === "unsupported"
            ? { word: "Not possible in this browser", tone: "muted" }
            : push === "ios-install"
              ? { word: "Needs the app on your Home Screen", tone: "muted" }
              : { word: "Not set up", tone: "muted" };
  const quietOn = !!(prefs.quiet_hours_from || prefs.quiet_hours_to);
  const quietHalf = quietOn && !(prefs.quiet_hours_from && prefs.quiet_hours_to);

  return (
    <Card id="notifications" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>
          Pick a preset, or set each group. <strong>Pop up</strong>: it buzzes your phone or shows on your computer, and is in the bell 🔔. <strong>Bell only</strong>: it waits in the bell (and in the morning email if still unread). <strong>Off</strong>: you don&apos;t get it at all — not even in the bell.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {/* Searches every part of this card, not only the groups. */}
        {/* Short placeholder (never cut off); the examples go underneath (Prompt 16B). */}
        <div className="grid gap-1">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a setting" aria-label="Find a setting" aria-describedby="prefs-find-hint" className="pl-9" data-prefs-find />
          </label>
          <p id="prefs-find-hint" className="text-xs text-muted-foreground">
            e.g. leave, quiet, email, test
          </p>
        </div>
        {!found.any && <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground" data-prefs-nomatch>No setting matches “{q}”. Try <em>visit</em>, <em>quiet</em>, <em>email</em> or <em>urgent</em>.</p>}

        {/* This device */}
        {parts.device && (
        <div className="grid gap-3 rounded-xl border p-4" data-prefs-part="device" data-device-status={status.word}>
          <p className="flex flex-wrap items-center justify-between gap-2 font-medium">
            <span className="flex items-center gap-2">
              <DeviceIcon className="size-5 text-primary" aria-hidden /> <Hl q={q} text={`Pop-ups on ${device}`} />
            </span>
            <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-medium", status.tone === "good" ? "bg-success/15 text-success" : status.tone === "bad" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")} data-device-word>
              {status.word}
            </span>
          </p>
          {push !== "checking" && (
            <p className="text-sm text-muted-foreground" data-permission={permission}>
              <Hl q={q} text="Browser permission" />: <strong className="font-medium text-foreground">{PERMISSION_LABEL[permission]}</strong>
            </p>
          )}
          {!pushAvailable ? (
            <p className="text-sm text-muted-foreground">Pop-ups aren&apos;t switched on for Orion Projects yet — your administrator has to set them up. Everything still arrives in the bell 🔔.</p>
          ) : push === "ios-install" ? (
            <p className="text-sm text-muted-foreground">
              On iPhone, first add Orion Projects to your Home Screen: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>, open it from there, then come back here.
            </p>
          ) : push === "unsupported" ? (
            <p className="text-sm text-muted-foreground">This browser can&apos;t show pop-ups. Try Chrome, Edge, Safari or Firefox.</p>
          ) : push === "denied" ? (
            <p className="text-sm text-muted-foreground">
              {phone
                ? "Notifications are blocked for this app. Allow them in your phone's Settings → Apps → (your browser or Orion Projects) → Notifications, then reload."
                : "Notifications are blocked for this site. Click the padlock (or site icon) left of the address → Notifications → Allow, then reload this page."}
            </p>
          ) : push === "on" ? (
            <p className="text-sm text-muted-foreground">Pop-ups come to {device} when your settings below say so.</p>
          ) : push === "off" ? (
            <p className="text-sm text-muted-foreground">{device === "this phone" ? "This phone" : "This computer"} isn&apos;t set up for pop-ups yet. Turn them on to get them here; the bell 🔔 fills either way.</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {pushAvailable && push === "off" && (
              <Button onClick={enablePush} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <BellRing aria-hidden />} {busy ? "Turning on…" : "Turn on pop-ups"}
              </Button>
            )}
            {pushAvailable && push === "on" && (
              <>
                <Button
                  variant="outline"
                  className="h-11"
                  disabled={busy}
                  onClick={async () => {
                    const res = await sendTestNotification();
                    if (!res.ok) return void toast.error(res.error);
                    toast.success(res.data?.pushed ? "Test sent — it should pop up in a moment (and it's in the bell)." : "Test added to your bell. The pop-up couldn't be delivered to this device.");
                  }}
                  data-test-push
                >
                  <Send aria-hidden /> Send a test
                </Button>
                <Button variant="ghost" className="h-11" disabled={busy} onClick={disablePush}>
                  Turn off on {device}
                </Button>
              </>
            )}
            {permission === "granted" && push !== "on" && (
              <Button variant="outline" className="h-11" onClick={async () => ((await testHere()) ? toast.success("A test pop-up was shown here.") : toast.error("This browser couldn't show a pop-up."))} data-test-local>
                <Send aria-hidden /> Show a test pop-up here
              </Button>
            )}
          </div>
          {push !== "on" && permission !== "granted" && push !== "checking" && (
            <p className="text-sm text-muted-foreground" data-test-hint>
              <Hl q={q} text="A test pop-up can be sent once pop-ups are allowed here." />
            </p>
          )}
          {busy && <p className="text-sm text-muted-foreground">{phone ? "If your phone asks, tap Allow." : "If your browser asks, click Allow."}</p>}
          <PushProblemNote problem={problem} />
        </div>
        )}

        {parts.master && (
        <label className="flex items-center justify-between gap-4" data-prefs-part="master">
          <span>
            <span className="block font-medium"><Hl q={q} text="Pop-ups on all my devices" /></span>
            <span className="block text-sm text-muted-foreground">Phones and computers. Off: nothing pops up anywhere; the bell 🔔 still fills.</span>
          </span>
          <Switch checked={prefs.push_enabled} onCheckedChange={(v) => save({ ...prefs, push_enabled: v })} disabled={pending} aria-label="Pop-ups on all my devices" />
        </label>
        )}

        {/* One tap: presets only choose what pops up — nothing is switched off. */}
        {parts.presets && (
        <fieldset className="@container grid gap-2" data-prefs-presets data-prefs-part="presets">
          <legend className="mb-1 font-medium"><Hl q={q} text="What pops up" /></legend>
          <div className="grid gap-2 @lg:grid-cols-3">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                aria-pressed={preset === p.key}
                disabled={pending}
                onClick={() => save({ ...prefs, types: presetTypes(p.key) })}
                className={cn("grid min-h-11 content-start gap-1 rounded-xl border p-3 text-left hover:bg-accent", preset === p.key && "border-primary bg-primary/10 ring-1 ring-primary")}
                data-preset={p.key}
              >
                <span className="font-semibold"><Hl q={q} text={p.label} /></span>
                <span className="text-xs text-muted-foreground">{p.hint}</span>
              </button>
            ))}
          </div>
          {!preset && <p className="text-sm text-muted-foreground" data-preset-custom>Custom — you&apos;ve changed some below. Choose a preset to start again.</p>}
        </fieldset>
        )}

        {(groups.length > 0 || parts.system) && (
        <div className="grid gap-2" data-prefs-groups>
          <p className="font-medium">By group</p>
          <ul className="grid gap-2">
            {groups.map((g) => (
              <GroupRow
                key={g.key}
                g={g}
                q={q}
                full={PREF_GROUPS.find((x) => x.key === g.key)!}
                types={prefs.types}
                open={!!q || openGroup === g.key}
                onToggle={() => setOpenGroup((o) => (o === g.key ? null : g.key))}
                disabled={pending}
                onChange={(types) => save({ ...prefs, types })}
              />
            ))}
            {parts.system && (
              <li className="flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 py-2" data-prefs-group="system" data-prefs-part="system">
                <span>
                  <span className="block font-medium"><Hl q={q} text="System" /></span>
                  <span className="block text-sm text-muted-foreground"><Hl q={q} text="Messages from an administrator — always on, and they pop up even in quiet hours." /></span>
                </span>
                <span className="shrink-0 text-sm font-medium text-muted-foreground">Always on</span>
              </li>
            )}
          </ul>
        </div>
        )}

        {parts.quiet && (
        <div className="grid gap-2" data-prefs-part="quiet">
          <label className="flex items-center justify-between gap-4">
            <span>
              <span className="block font-medium"><Hl q={q} text="Quiet hours" /></span>
              <span className="block text-sm text-muted-foreground" data-quiet-summary>
                {quietOn && !quietHalf ? `On: ${prefs.quiet_hours_from} – ${prefs.quiet_hours_to}, every day (Malta time).` : quietHalf ? "Set both times, or turn quiet hours off." : "Off — pop-ups can come at any time."}
              </span>
            </span>
            <Switch
              checked={quietOn}
              disabled={pending}
              aria-label="Quiet hours"
              onCheckedChange={(v) => save({ ...prefs, quiet_hours_from: v ? DEFAULT_QUIET.from : null, quiet_hours_to: v ? DEFAULT_QUIET.to : null })}
            />
          </label>
          {quietOn && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                From
                <Input type="time" className="w-32" value={prefs.quiet_hours_from ?? ""} onChange={(e) => save({ ...prefs, quiet_hours_from: e.target.value || null })} aria-label="Quiet hours start" />
                to
                <Input type="time" className="w-32" value={prefs.quiet_hours_to ?? ""} onChange={(e) => save({ ...prefs, quiet_hours_to: e.target.value || null })} aria-label="Quiet hours end" />
              </div>
              <p className="text-sm text-muted-foreground">
                The same times every day, weekends included (different days aren&apos;t possible). Nothing pops up then; it still lands in the bell 🔔 — it isn&apos;t sent again later. Messages from an administrator still pop up.
              </p>
            </>
          )}
        </div>
        )}

        {parts.email && (
        <div className="grid gap-1" data-prefs-part="email">
          <label className="flex items-center justify-between gap-4">
            <span>
              <span className="block font-medium"><Hl q={q} text="Daily email summary" /></span>
              <span className="block text-sm text-muted-foreground">Every morning: your tasks due soon, and the last day&apos;s notifications you haven&apos;t read — bell-only ones included. Only sent when there&apos;s something to tell you.</span>
            </span>
            <Switch checked={prefs.email_digest} onCheckedChange={(v) => save({ ...prefs, email_digest: v })} disabled={pending} aria-label="Daily email summary" />
          </label>
          <p className="text-sm text-muted-foreground" data-email-where>
            {!emailAvailable
              ? "Email isn't set up on this server yet, so no summary is being sent right now."
              : !email
                ? "Your profile has no email address, so there's nowhere to send it."
                : <>Sent at about 6:30 in the morning (7:30 in summer), Malta time, to <strong className="font-medium text-foreground">{email}</strong>.</>}
          </p>
        </div>
        )}
      </CardContent>
    </Card>
  );
}

const LEVELS: { value: Level; label: string }[] = [
  { value: "push", label: "Pop up" },
  { value: "bell", label: "Bell only" },
  { value: "off", label: "Off" },
];

/** A group: one switch for all of it, and (opened) each kind on its own. */
function GroupRow({ g, q, full, types, open, onToggle, disabled, onChange }: { g: PrefGroup; q: string; full: PrefGroup; types: Record<string, boolean>; open: boolean; onToggle: () => void; disabled: boolean; onChange: (t: Record<string, boolean>) => void }) {
  const on = full.types.some((t) => levelOf(types, t) !== "off");
  const setAll = (v: boolean) => {
    let t = types;
    // On again: the group pops up (what it was before it went off isn't kept).
    for (const x of full.types) t = setLevel(t, x, v ? "push" : "off");
    onChange(t);
  };
  return (
    <li className="rounded-xl border" data-prefs-group={g.key}>
      <div className="flex min-h-11 items-center gap-2 px-3 py-2">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
          <span className="min-w-0">
            <span className="block font-medium"><Hl q={q} text={g.label} /></span>
            <span className="block text-sm text-muted-foreground" data-group-summary>
              {groupSummary(types, full)}
            </span>
          </span>
        </button>
        <Switch checked={on} onCheckedChange={setAll} disabled={disabled} aria-label={`${g.label}: ${on ? "on" : "off"}`} />
      </div>
      {open && (
        <ul className="grid gap-1 border-t px-3 py-2">
          <li className="pb-1 text-xs text-muted-foreground"><Hl q={q} text={g.hint} /></li>
          {g.types.map((t) => (
            <li key={t.key} className="grid gap-1 sm:flex sm:min-h-11 sm:items-center sm:justify-between sm:gap-4" data-pref-type={t.key}>
              <span className="text-sm"><Hl q={q} text={t.label} /></span>
              <NativeSelect
                aria-label={t.label}
                value={levelOf(types, t)}
                disabled={disabled}
                onChange={(e) => onChange(setLevel(types, t, e.target.value as Level))}
                className="sm:w-36"
              >
                {LEVELS.filter((l) => !t.pushOnly || l.value !== "bell").map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </NativeSelect>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
