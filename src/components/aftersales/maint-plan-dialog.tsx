"use client";

import { MapPin, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { savePlan } from "@/app/(app)/aftersales/maintenance-actions";
import { Field, MoreOptions, useDirty, useValidation } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { SearchPicker, type PickItem } from "@/components/forms/search-picker";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { MAINT_KIND, MAINT_KINDS, type MaintKind, type MaintUnit } from "@/lib/maintenance";
import { pushRecent } from "@/lib/recents";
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

  const errors: Record<string, string> = {};
  if (!title.trim()) errors.title = "Give the plan a name, e.g. Six-monthly AC service";
  if (!customer) errors.customer = "Choose the customer";
  if (repeat === "custom" && !(Number(customCount) >= 1 && Number(customCount) <= 120)) errors.every = "Enter how often — 1 to 120";
  if (!(Number(remind) >= 0 && Number(remind) <= 365) || remind.trim() === "") errors.remind = "Enter 0 to 365 days";
  if (notice !== "" && !(Number(notice) >= 0 && Number(notice) <= 365)) errors.notice = "Enter 0 to 365 days, or leave it empty";
  const v = useValidation(errors);
  const dirty = useDirty({ customer: customer?.id ?? null, siteId, projectId, kind, title, notes, repeat, customUnit, customCount, nextDue, remind, assignee, supplier, reference, notice, autoJob });
  const [formError, setFormError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!v.check() || !customer) return;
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
    // Everything entered stays; the reason shows above the buttons.
    if (!res.ok) return setFormError(res.error);
    if (assignee) pushRecent("people", assignee);
    toast.success(res.message ?? "Saved");
    onClose();
    if (!plan) router.push(`/aftersales/maintenance/${res.data!.id}`);
    else router.refresh();
  }

  const siteItems: PickItem[] = sites.map((x) => ({ id: x.id, label: x.name, sub: x.address, icon: MapPin }));
  const kindName = kind === "renewal" ? "Looked after by" : "Technician";
  return (
    <FormSheet
      title={plan ? "Edit maintenance plan" : "New maintenance plan"}
      description="For any customer — a finished project, or an older job that was never in the app."
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={dirty}
      error={formError}
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} data-create-submit>
            {!busy && <Save aria-hidden />} {plan ? "Save" : "Add plan"}
          </SheetSubmit>
        </>
      }
    >
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Type</legend>
        <div className="grid grid-cols-3 gap-2">
          {MAINT_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn("flex min-h-11 flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-center text-xs font-medium", kind === k ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-accent")}
            >
              <span className="text-base leading-none" aria-hidden>
                {MAINT_KIND[k].emoji}
              </span>
              {MAINT_KIND[k].short}
            </button>
          ))}
        </div>
      </fieldset>
      <Field id="mp-title" label="Name" required error={v.error("title")} onTouched={() => v.touch("title")}>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder={kind === "renewal" ? "e.g. PBX yearly subscription" : kind === "equipment" ? "e.g. Fire extinguishers – yearly service" : "e.g. Six-monthly AC service"}
        />
      </Field>
      <Field id="mp-customer" label="Customer" required error={v.error("customer")} hint="Search by name, contact, email or phone — or add a new one.">
        <CustomerPicker
          customers={lookups.customers}
          contacts={lookups.contacts}
          value={customer}
          onChange={(c) => {
            setCustomer(c ? { id: c.id, name: c.name } : null);
            const ss = c ? lookups.sites.filter((x) => x.customer_id === c.id) : [];
            setSiteId(ss.length === 1 ? ss[0].id : "");
            if (ss.length === 1 && ss[0].project_id && !projectId) setProjectId(ss[0].project_id);
          }}
        />
      </Field>
      {customer && (
        <Field id="mp-site" label="Site" hint={sites.length ? (sites.length === 1 ? "Their only site — filled in." : undefined) : "This customer has no sites yet (add them on the customer's page)."}>
          <SearchPicker
            items={siteItems}
            value={siteId || null}
            onChange={(id) => {
              setSiteId(id ?? "");
              const x = sites.find((y) => y.id === id);
              if (x?.project_id && !projectId) setProjectId(x.project_id);
            }}
            placeholder={sites.length ? "Choose the site" : "No sites yet"}
            title="Which site?"
            searchPlaceholder="Find a site or address"
            icon={MapPin}
            disabled={!sites.length}
          />
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="mp-repeat" label={kind === "renewal" ? "Renews" : "How often"}>
          <NativeSelect value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            {REPEATS.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="mp-next" label={kind === "renewal" ? "Renewal date" : "Next due"} hint={nextDue ? "Reminders and the calendar start from this date." : "Empty = the client hasn't confirmed yet (it goes under Date to confirm)."}>
          <DateInput value={nextDue} onChange={(e) => setNextDue(e.target.value)} min={plan ? undefined : addYearsBack(today)} placeholder="Date to confirm" />
        </Field>
      </div>
      {nextDue && (
        <button type="button" className="-mt-3 inline-flex h-11 items-center justify-self-start text-xs font-medium text-primary hover:underline" onClick={() => setNextDue("")}>
          Clear date (to confirm)
        </button>
      )}
      {repeat === "custom" && (
        <Field id="mp-every" label="Every" required error={v.error("every")} as="fieldset" onTouched={() => v.touch("every")}>
          <div className="grid grid-cols-2 gap-2">
            <Input type="number" inputMode="numeric" min={1} max={120} value={customCount} onChange={(e) => setCustomCount(e.target.value)} aria-label="How many" />
            <NativeSelect value={customUnit} onChange={(e) => setCustomUnit(e.target.value as MaintUnit)} aria-label="Weeks, months or years">
              <option value="weeks">weeks</option>
              <option value="months">months</option>
              <option value="years">years</option>
            </NativeSelect>
          </div>
        </Field>
      )}
      <Field id="mp-assignee" label={kindName}>
        <SearchPicker
          items={lookups.people.map((x) => ({ id: x.id, label: x.name, person: true }))}
          value={assignee || null}
          onChange={(id) => setAssignee(id ?? "")}
          placeholder="Not yet"
          noneLabel="Not yet"
          title={kind === "renewal" ? "Who looks after it?" : "Which technician?"}
          searchPlaceholder="Find a colleague"
          recentKey="people"
        />
      </Field>

      <MoreOptions
        summary={[`remind ${remind || 0} days before`, projectId ? projects.find((x) => x.id === projectId)?.name : null, kind !== "renewal" && autoJob ? "makes the job" : null, kind === "renewal" && supplier ? supplier : null, notes ? "notes" : null].filter(Boolean).join(" · ")}
        defaultOpen={!!v.error("remind") || !!v.error("notice")}
      >
        <Field id="mp-remind" label="Remind (days before)" error={v.error("remind")} onTouched={() => v.touch("remind")}>
          <Input type="number" inputMode="numeric" min={0} max={365} value={remind} onChange={(e) => setRemind(e.target.value)} className="max-w-32" />
        </Field>
        <Field id="mp-project" label="Project">
          <SearchPicker
            items={projects.map((x) => ({ id: x.id, label: x.name }))}
            value={projectId || null}
            onChange={(id) => setProjectId(id ?? "")}
            placeholder="Not in the app"
            title="Which project?"
            searchPlaceholder="Find a project"
            recentKey="projects"
          />
        </Field>
        {kind === "renewal" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="mp-supplier" label="Supplier">
              <Input value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={160} placeholder="e.g. 3CX, Microsoft" />
            </Field>
            <Field id="mp-ref" label="Licence / contract no.">
              <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={160} />
            </Field>
            <Field id="mp-notice" label="Notice to cancel (days)" error={v.error("notice")} onTouched={() => v.touch("notice")} className="sm:col-span-2">
              <Input type="number" inputMode="numeric" min={0} max={365} value={notice} onChange={(e) => setNotice(e.target.value)} placeholder="e.g. 30" className="max-w-32" />
            </Field>
          </div>
        )}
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
        <Field id="mp-notes" label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={4000} placeholder={kind === "renewal" ? "e.g. 8 extensions, paid by the client yearly" : "e.g. Check filters and drain lines; keys at reception"} />
        </Field>
      </MoreOptions>
    </FormSheet>
  );
}

/** Older jobs can start with a date in the past (it will show as overdue), but not years back. */
function addYearsBack(today: string) {
  return `${Number(today.slice(0, 4)) - 5}${today.slice(4)}`;
}
