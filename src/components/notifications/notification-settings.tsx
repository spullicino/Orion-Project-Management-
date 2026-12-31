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
import { PREF_GROUPS, PRESETS, groupSummary, levelOf, presetOf, presetTypes, searchPrefs, setLevel, type Level, type PrefGroup } from "@/lib/notify-model";
import { cn } from "@/lib/utils";
import { PushProblemNote } from "./push-problem";
import { usePushDevice } from "./use-push-device";

export function NotificationSettings({ initial, pushAvailable }: { initial: NotificationPrefs; pushAvailable: boolean }) {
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
  const groups = searchPrefs(q);

  const { push, busy, enable: enablePush, disable: disablePush, problem } = usePushDevice({
    onEnabled: () => !prefs.push_enabled && save({ ...prefs, push_enabled: true }),
  });

  return (
    <Card id="notifications" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>
          Pick a preset, or set each group. <strong>Pop up</strong>: it buzzes your phone or shows on your computer, and is in the bell 🔔. <strong>Bell only</strong>: it waits in the bell (and in the morning email if still unread). <strong>Off</strong>: you don&apos;t get it at all — not even in the bell.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {/* This device */}
        <div className="grid gap-3 rounded-xl border p-4">
          <p className="flex items-center gap-2 font-medium">
            <DeviceIcon className="size-5 text-primary" aria-hidden /> Pop-ups on {device}
          </p>
          {!pushAvailable ? (
            <p className="text-sm text-muted-foreground">Pop-up notifications aren&apos;t set up for this app yet (ask your administrator — README, step “Push notifications”). Everything still arrives in the bell 🔔.</p>
          ) : push === "checking" ? (
            <p className="text-sm text-muted-foreground">Checking…</p>
          ) : push === "ios-install" ? (
            <p className="text-sm text-muted-foreground">
              On iPhone, first add Orion Projects to your Home Screen: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>, open it from there, then come back here.
            </p>
          ) : push === "unsupported" ? (
            <p className="text-sm text-muted-foreground">This browser can&apos;t show notifications. Try Chrome, Edge, Safari (iOS 16.4+, installed app) or Firefox.</p>
          ) : push === "denied" ? (
            <p className="text-sm text-muted-foreground">Notifications are blocked for this site. Allow them in your browser or phone settings, then reload.</p>
          ) : push === "on" ? (
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-medium text-success">
                <BellRing className="size-4" aria-hidden /> On
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  const res = await sendTestNotification();
                  if (!res.ok) return void toast.error(res.error);
                  toast.success(res.data?.pushed ? "Test sent — it should appear in a moment." : "Test added to your bell. The push couldn't be delivered to this device.");
                }}
              >
                <Send aria-hidden /> Send a test
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={disablePush}>
                Turn off on {device}
              </Button>
            </div>
          ) : (
            <>
              <Button onClick={enablePush} disabled={busy} className="justify-self-start">
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <BellRing aria-hidden />} {busy ? "Turning on…" : "Turn on notifications"}
              </Button>
              {busy && <p className="text-sm text-muted-foreground">If your phone asks, tap <strong>Allow</strong>.</p>}
              <PushProblemNote problem={problem} />
            </>
          )}
        </div>

        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block font-medium">Pop-ups on all my devices</span>
            <span className="block text-sm text-muted-foreground">Phones and computers. Off: nothing pops up anywhere; the bell 🔔 still fills.</span>
          </span>
          <Switch checked={prefs.push_enabled} onCheckedChange={(v) => save({ ...prefs, push_enabled: v })} disabled={pending} aria-label="Pop-ups on all my devices" />
        </label>

        {/* One tap: presets only choose what pops up — nothing is switched off. */}
        <fieldset className="grid gap-2" data-prefs-presets>
          <legend className="mb-1 font-medium">What pops up</legend>
          <div className="grid gap-2 sm:grid-cols-3">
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
                <span className="font-semibold">{p.label}</span>
                <span className="text-xs text-muted-foreground">{p.hint}</span>
              </button>
            ))}
          </div>
          {!preset && <p className="text-sm text-muted-foreground" data-preset-custom>Custom — you&apos;ve changed some below. Tap a preset to start again.</p>}
        </fieldset>

        <div className="grid gap-2" data-prefs-groups>
          <p className="font-medium">By group</p>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a setting (e.g. leave, visit, chat)" aria-label="Find a setting" className="pl-9" />
          </label>
          {groups.length === 0 && <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">No setting matches “{q}”.</p>}
          <ul className="grid gap-2">
            {groups.map((g) => (
              <GroupRow
                key={g.key}
                g={g}
                full={PREF_GROUPS.find((x) => x.key === g.key)!}
                types={prefs.types}
                open={!!q || openGroup === g.key}
                onToggle={() => setOpenGroup((o) => (o === g.key ? null : g.key))}
                disabled={pending}
                onChange={(types) => save({ ...prefs, types })}
              />
            ))}
            {!q && (
              <li className="flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 py-2" data-prefs-group="system">
                <span>
                  <span className="block font-medium">System</span>
                  <span className="block text-sm text-muted-foreground">Messages from an administrator — always on, and they pop up even in quiet hours.</span>
                </span>
                <span className="shrink-0 text-sm font-medium text-muted-foreground">Always on</span>
              </li>
            )}
          </ul>
        </div>

        <div className="grid gap-2">
          <span className="font-medium">Quiet hours</span>
          <span className="text-sm text-muted-foreground">Nothing pops up between these times (Malta time). It still lands in the bell 🔔 — it isn&apos;t sent again later.</span>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            From
            <Input type="time" className="w-32" value={prefs.quiet_hours_from ?? ""} onChange={(e) => save({ ...prefs, quiet_hours_from: e.target.value || null })} aria-label="Quiet hours start" />
            to
            <Input type="time" className="w-32" value={prefs.quiet_hours_to ?? ""} onChange={(e) => save({ ...prefs, quiet_hours_to: e.target.value || null })} aria-label="Quiet hours end" />
          </div>
        </div>

        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block font-medium">Daily email summary</span>
            <span className="block text-sm text-muted-foreground">Every morning: your tasks due soon, and the last day&apos;s notifications you haven&apos;t read — bell-only ones included.</span>
          </span>
          <Switch checked={prefs.email_digest} onCheckedChange={(v) => save({ ...prefs, email_digest: v })} disabled={pending} />
        </label>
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
function GroupRow({ g, full, types, open, onToggle, disabled, onChange }: { g: PrefGroup; full: PrefGroup; types: Record<string, boolean>; open: boolean; onToggle: () => void; disabled: boolean; onChange: (t: Record<string, boolean>) => void }) {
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
            <span className="block font-medium">{g.label}</span>
            <span className="block text-sm text-muted-foreground" data-group-summary>
              {groupSummary(types, full)}
            </span>
          </span>
        </button>
        <Switch checked={on} onCheckedChange={setAll} disabled={disabled} aria-label={`${g.label}: ${on ? "on" : "off"}`} />
      </div>
      {open && (
        <ul className="grid gap-1 border-t px-3 py-2">
          <li className="pb-1 text-xs text-muted-foreground">{g.hint}</li>
          {g.types.map((t) => (
            <li key={t.key} className="grid gap-1 sm:flex sm:min-h-11 sm:items-center sm:justify-between sm:gap-4" data-pref-type={t.key}>
              <span className="text-sm">{t.label}</span>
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
