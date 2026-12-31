"use client";

import { SearchPicker } from "@/components/forms/search-picker";
import { Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { savePlan } from "@/app/(app)/aftersales/maintenance-actions";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { MAINT_KIND, MAINT_KINDS, type MaintKind, type MaintUnit } from "@/lib/maintenance";
import { cn } from "@/lib/utils";
import type { AsLookups, MaintPlan } from "@/types/aftersales";
import { CustomerPicker } from "./customer-picker";

/** Quick choices for how often; "Custom" shows the number and unit. */
const REPEATS: { key: string; label: string; unit: MaintUnit | null; count: number | null }[] = [
  { key: "1m", label: "Monthly", unit: "months", count: 1 },
  { key: "3m", label: "Every 3 months", unit: "months", count: 3 },
  { key: "6m", label: "Every 6 months", unit: "months", count: 6 },
  { key: "1y", label: "Yearly", unit: "years", count: 1 },
  { key: "2y", label: "Every 2 years", unit: "years", count: 2 },
  { key: "once", label: "Once only", unit: null, count: null },
  { key: "custom", label: "Custom…", unit: null, count: null },
];
const repeatKey = (unit: MaintUnit | null, count: number | null) =>
  REPEATS.find((r) => r.key !== "custom" && r.unit === unit && r.count === count)?.key ?? "custom";

export type PlanPreset = { customer?: { id: string; name: string }; siteId?: string; projectId?: string; title?: string };

/** Add or change a maintenance plan (administrators and managers). */
export function MaintPlanDialog({
  lookups,
  plan,
  preset,
  projects,
  today,
  onClose,
}: {
  lookups: AsLookups;
  plan?: MaintPlan;
  preset?: PlanPreset;
  projects: { id: string; name: string }[];
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const initialCustomer = plan ? { id: plan.customer_id, name: lookups.customers.find((c) => c.id === plan.customer_id)?.name ?? "Customer" } : (preset?.customer ?? null);
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(initialCustomer);
  const [siteId, setSiteId] = useState(plan?.site_id ?? preset?.siteId ?? "");
  const [projectId, setProjectId] = useState(plan?.project_id ?? preset?.projectId ?? "");
  const [kind, setKind] = useState<MaintKind>(plan?.kind ?? "visit");
  const [title, setTitle] = useState(plan?.title ?? preset?.title ?? "");
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [repeat, setRepeat] = useState(plan ? repeatKey(plan.every_unit, plan.every_count) : "6m");
  const [customUnit, setCustomUnit] = useState<MaintUnit>(plan?.every_unit ?? "months");
  const [customCount, setCustomCount] = useState(String(plan?.every_count ?? 4));
  const [nextDue, setNextDue] = useState(plan?.next_due ?? "");
  const [remind, setRemind] = useState(String(plan?.remind_days ?? 14));
  const [assignee, setAssignee] = useState(plan?.assigned_to ?? "");
  const [supplier, setSupplier] = useState(plan?.supplier ?? "");
  const [reference, setReference] = useState(plan?.reference ?? "");
  const [notice, setNotice] = useState(plan?.notice_days == null ? "" : String(plan.notice_days));
  const [autoJob, setAutoJob] = useState(plan?.auto_job ?? false);
  const [busy, setBusy] = useState(false);

  const sites = customer ? lookups.sites.filter((s) => s.customer_id === customer.id) : [];
  const r = REPEATS.find((x) => x.key === repeat)!;
  const unit = repeat === "custom" ? customUnit : r.unit;
  const count = repeat === "custom" ? Number(customCount) || null : r.count;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!customer) return void toast.error("Choose the customer");
    setBusy(true);
    const res = await savePlan(plan?.id ?? null, {
      customer_id: customer.id,
      site_id: siteId || null,
      project_id: projectId || null,
      kind,
      title,
      notes,
      every_unit: unit,
      every_count: count,
      next_due: nextDue || null,
      remind_days: Number(remind) || 0,
      assigned_to: assignee || null,
      supplier,
      reference,
      notice_days: notice === "" ? null : Number(notice),
      auto_job: autoJob || plan?.auto_job ? autoJob : undefined,
    });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Saved");
    onClose();
    if (!plan) router.push(`/aftersales/maintenance/${res.data!.id}`);
    else router.refresh();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={plan ? "Edit maintenance plan" : "New maintenance plan"}
        description="For any customer — a finished project, or an older job that was never in the app."
        className="max-w-lg"
      >
        <form className="grid gap-3" onSubmit={submit}>
          <div className="grid gap-1 text-sm font-medium">
            Type
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Type of plan">
              {MAINT_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    "flex min-h-11 flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-center text-xs font-medium",
                    kind === k ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-accent",
                  )}
                >
                  <span className="text-base leading-none" aria-hidden>
                    {MAINT_KIND[k].emoji}
                  </span>
                  {MAINT_KIND[k].short}
                </button>
              ))}
            </div>
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Name
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              required
              placeholder={kind === "renewal" ? "e.g. PBX yearly subscription" : kind === "equipment" ? "e.g. Fire extinguishers – yearly service" : "e.g. Six-monthly AC service"}
            />
          </label>
          <div className="grid gap-1 text-sm font-medium">
            Customer
            <CustomerPicker
              customers={lookups.customers}
              contacts={lookups.contacts}
              value={customer}
              onChange={(c) => {
                setCustomer(c ? { id: c.id, name: c.name } : null);
                const ss = c ? lookups.sites.filter((s) => s.customer_id === c.id) : [];
                setSiteId(ss.length === 1 ? ss[0].id : "");
              }}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Site
              <NativeSelect
                value={siteId}
                onChange={(e) => {
                  setSiteId(e.target.value);
                  const s = sites.find((x) => x.id === e.target.value);
                  if (s?.project_id && !projectId) setProjectId(s.project_id);
                }}
                disabled={!customer}
              >
                <option value="">{customer && !sites.length ? "No sites yet" : "—"}</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <div className="grid min-w-0 gap-1 text-sm font-medium">
              <span id="mp-project-label">Project (optional)</span>
              <SearchPicker
                aria-labelledby="mp-project-label"
                items={projects.map((p) => ({ id: p.id, label: p.name }))}
                value={projectId || null}
                onChange={(id) => setProjectId(id ?? "")}
                placeholder="Not in the app"
                title="Which project?"
                searchPlaceholder="Find a project"
                recentKey="projects"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              {kind === "renewal" ? "Renews" : "How often"}
              <NativeSelect value={repeat} onChange={(e) => setRepeat(e.target.value)}>
                {REPEATS.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              {kind === "renewal" ? "Renewal date" : "Next due"}
              <DateInput value={nextDue} onChange={(e) => setNextDue(e.target.value)} min={plan ? undefined : addYearsBack(today)} placeholder="Date to confirm" aria-label={kind === "renewal" ? "Renewal date" : "Next due"} />
            </label>
          </div>
          <p className="-mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {nextDue ? "Reminders and the calendar start from this date." : "Leave empty if the client hasn't confirmed yet — the plan goes under Date to confirm."}
            {nextDue && (
              <button type="button" className="inline-flex h-11 items-center font-medium text-primary hover:underline md:h-auto" onClick={() => setNextDue("")}>
                Clear date (to confirm)
              </button>
            )}
          </p>
          {repeat === "custom" && (
            <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 text-sm font-medium">
              Every
              <Input type="number" inputMode="numeric" min={1} max={120} value={customCount} onChange={(e) => setCustomCount(e.target.value)} aria-label="How many" />
              <NativeSelect value={customUnit} onChange={(e) => setCustomUnit(e.target.value as MaintUnit)} aria-label="Weeks, months or years">
                <option value="weeks">weeks</option>
                <option value="months">months</option>
                <option value="years">years</option>
              </NativeSelect>
            </div>
          )}
          {kind === "renewal" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1 text-sm font-medium">
                Supplier
                <Input value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={160} placeholder="e.g. 3CX, Microsoft" />
              </label>
              <label className="grid min-w-0 gap-1 text-sm font-medium">
                Licence / contract no. (optional)
                <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={160} />
              </label>
              <label className="grid min-w-0 gap-1 text-sm font-medium sm:col-span-2">
                Notice to cancel (days, optional)
                <Input type="number" inputMode="numeric" min={0} max={365} value={notice} onChange={(e) => setNotice(e.target.value)} placeholder="e.g. 30" />
              </label>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1 text-sm font-medium">
              <span id="mp-assignee-label">{kind === "renewal" ? "Looked after by" : "Technician"}</span>
              <SearchPicker
                aria-labelledby="mp-assignee-label"
                items={lookups.people.map((p) => ({ id: p.id, label: p.name, person: true }))}
                value={assignee || null}
                onChange={(id) => setAssignee(id ?? "")}
                placeholder="Not yet"
                noneLabel="Not yet"
                title={kind === "renewal" ? "Who looks after it?" : "Which technician?"}
                searchPlaceholder="Find a colleague"
                recentKey="people"
              />
            </div>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Remind (days before)
              <Input type="number" inputMode="numeric" min={0} max={365} value={remind} onChange={(e) => setRemind(e.target.value)} />
            </label>
          </div>
          {kind !== "renewal" && (
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <span>
                <span className="block font-medium">Make the job by itself</span>
                <span className="block text-xs text-muted-foreground">
                  On the first reminder day{Number(remind) ? ` (${remind} days before)` : ""}, a ticket with a visit is made for the technician. Signing the visit marks the plan done.
                </span>
              </span>
              <Switch checked={autoJob} onCheckedChange={setAutoJob} aria-label="Make the job by itself" />
            </label>
          )}
          <label className="grid gap-1 text-sm font-medium">
            Notes (optional)
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={4000} placeholder={kind === "renewal" ? "e.g. 8 extensions, paid by the client yearly" : "e.g. Check filters and drain lines; keys at reception"} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !title.trim() || !customer}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} {plan ? "Save" : "Add plan"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Older jobs can start with a date in the past (it will show as overdue), but not years back. */
function addYearsBack(today: string) {
  return `${Number(today.slice(0, 4)) - 5}${today.slice(4)}`;
}
