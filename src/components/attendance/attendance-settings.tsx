"use client";

import { Loader2, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveLeaveType, saveOtSettings } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { TaLeaveType, TaSettings } from "@/lib/data/attendance";

const COLORS = ["#2d57a3", "#dc2626", "#64748b", "#475569", "#db2777", "#7c3aed", "#ea580c", "#0d9488", "#16a34a", "#ca8a04"];

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

/** Administrators and HR: overtime rules and leave types. */
export function AttendanceSettings({ settings, leaveTypes }: { settings: TaSettings; leaveTypes: TaLeaveType[] }) {
  const router = useRouter();
  const [ot, setOt] = useState({ ...settings, hours: String(settings.ot_after_daily_hours) });
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<TaLeaveType | "new" | null>(null);

  return (
    <div className="grid max-w-3xl gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Overtime</CardTitle>
          <CardDescription>Used to split hours into normal and overtime in the reports. Each employee&apos;s overtime rate is in their details.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const res = await saveOtSettings({
                ot_after_daily_hours: Number(ot.hours.replace(",", ".")),
                ot_saturday: ot.ot_saturday,
                ot_sunday: ot.ot_sunday,
                ot_public_holidays: ot.ot_public_holidays,
              });
              setBusy(false);
              if (!res.ok) return void toast.error(res.error);
              toast.success("Overtime rules saved");
              router.refresh();
            }}
          >
            <FormField id="ot-hours" label="Overtime after this many hours on a working day">
              <Input value={ot.hours} onChange={(e) => setOt((x) => ({ ...x, hours: e.target.value }))} inputMode="decimal" className="max-w-32" />
            </FormField>
            <Toggle label="All hours on Saturday are overtime" checked={ot.ot_saturday} onChange={(v) => setOt((x) => ({ ...x, ot_saturday: v }))} />
            <Toggle label="All hours on Sunday are overtime" checked={ot.ot_sunday} onChange={(v) => setOt((x) => ({ ...x, ot_sunday: v }))} />
            <Toggle label="All hours on Malta public holidays are overtime" checked={ot.ot_public_holidays} onChange={(v) => setOt((x) => ({ ...x, ot_public_holidays: v }))} />
            <Button type="submit" disabled={busy} className="justify-self-start">
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save overtime rules
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>Leave types</CardTitle>
            <CardDescription>What people can apply for. Switch one off instead of deleting it, so past leave keeps its type.</CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
            <Plus aria-hidden /> Add
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y">
            {leaveTypes.map((t) => (
              <li key={t.id} className={`flex min-h-14 items-center gap-3 px-4 py-2 ${t.active ? "" : "opacity-60"}`}>
                <span className="size-3 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[t.paid ? "Paid" : "Unpaid", t.deducts_annual && "comes off annual leave", t.needs_certificate && "certificate needed", !t.active && "switched off"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <Button variant="ghost" size="icon" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                  <Pencil aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {editing && <LeaveTypeDialog type={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function LeaveTypeDialog({ type, onClose }: { type: TaLeaveType | null; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    name: type?.name ?? "",
    paid: type?.paid ?? true,
    deducts_annual: type?.deducts_annual ?? false,
    needs_certificate: type?.needs_certificate ?? false,
    color: type?.color ?? COLORS[8],
    active: type?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={type ? "Edit leave type" : "Add a leave type"}>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveLeaveType({ id: type?.id, ...v });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            onClose();
            router.refresh();
          }}
        >
          <FormField id="lt-name" label="Name">
            <Input value={v.name} onChange={(e) => setV((x) => ({ ...x, name: e.target.value }))} maxLength={60} required />
          </FormField>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Colour on the calendar</legend>
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  aria-pressed={v.color === c}
                  onClick={() => setV((x) => ({ ...x, color: c }))}
                  className={`size-11 rounded-full border-4 ${v.color === c ? "border-foreground" : "border-transparent"}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </fieldset>
          <Toggle label="Paid" checked={v.paid} onChange={(b) => setV((x) => ({ ...x, paid: b }))} />
          <Toggle label="Comes off the annual leave allowance" checked={v.deducts_annual} onChange={(b) => setV((x) => ({ ...x, deducts_annual: b }))} />
          <Toggle label="Certificate needed" hint="e.g. a doctor's certificate for sick leave" checked={v.needs_certificate} onChange={(b) => setV((x) => ({ ...x, needs_certificate: b }))} />
          <Toggle label="In use" checked={v.active} onChange={(b) => setV((x) => ({ ...x, active: b }))} />
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} Save
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
