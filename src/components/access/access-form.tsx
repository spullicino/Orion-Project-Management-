"use client";

import { KeyRound, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { askForAccess } from "@/app/(app)/access/actions";
import { giveAccess } from "@/app/(app)/admin/access/actions";
import { Field } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { AccountKind } from "@/lib/access/account";
import { defaultEndDate, isCrmPermission, MODULE_SCOPES, PERMISSION_GROUPS, PERMISSIONS, SCOPES, type ModuleScope, type Permission, type ScopeType } from "@/lib/access/model";
import { cn } from "@/lib/utils";

export type Option = { id: string; name: string; kind?: AccountKind };

/**
 * Give access (administrators) or ask for it (managers): who, what, where, how much, until when, why.
 * One row per ticked permission is made. Tender-only / external access always has an end date (90 days
 * unless changed); the database insists on it too.
 */
export function AccessForm({
  mode,
  onClose,
  people,
  teams,
  clients,
  projects,
  categories = [],
  tenders = [],
  fixed,
}: {
  mode: "give" | "ask";
  onClose: () => void;
  people: Option[];
  teams: Option[];
  clients: Option[];
  projects: Option[];
  /** Work categories (database update 0076); none: the category is typed in. */
  categories?: Option[];
  /** Tenders this person may see (database update 0078); none: the id is pasted. */
  tenders?: Option[];
  /** Opened from a person or team page: that one, not chosen. */
  fixed?: { type: "user" | "team"; id: string };
}) {
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [subjectType, setSubjectType] = useState<"user" | "team">(fixed?.type ?? "user");
  const [subjectId, setSubjectId] = useState(fixed?.id ?? "");
  const [perms, setPerms] = useState<Permission[]>(["tender.view"]);
  const [scopeType, setScopeType] = useState<ScopeType>("module");
  const [scopeId, setScopeId] = useState("");
  const [moduleId, setModuleId] = useState<ModuleScope>("tenders");
  const [maxValue, setMaxValue] = useState("");
  const person = subjectType === "user" ? people.find((p) => p.id === subjectId) : undefined;
  const limited = !!person?.kind && person.kind !== "staff";
  const [endDate, setEndDate] = useState(() => defaultEndDate(limited));
  const [endTouched, setEndTouched] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  // Choosing a tender-only / external person: fill in the 90-day end (unless one was typed).
  const [lastLimited, setLastLimited] = useState(limited);
  if (limited !== lastLimited) {
    setLastLimited(limited);
    if (!endTouched) setEndDate(defaultEndDate(limited));
  }

  // Tender-only / external access is per tender (or all tenders): no client / project / team scopes.
  const scopes = useMemo(() => (limited ? SCOPES.filter((s) => s.key === "module" || s.key === "tender") : SCOPES), [limited]);
  // …and never CRM: no opportunity permissions, no "All opportunities".
  const permissions = limited ? PERMISSIONS.filter((p) => !isCrmPermission(p.key)) : PERMISSIONS;
  const moduleScope: ModuleScope = limited ? "tenders" : moduleId;
  const scopeChoices = scopeType === "client" ? clients : scopeType === "project" ? projects : scopeType === "team" ? teams : scopeType === "category" && categories.length ? categories : scopeType === "tender" && tenders.length ? tenders : null;

  const errs = {
    subject: !subjectId ? `Choose the ${subjectType === "user" ? "person" : "team"}` : null,
    perms: !perms.length ? "Tick at least one" : limited && perms.some(isCrmPermission) ? "Tender-only and external people can't have opportunities or quotes" : null,
    scope: scopeType !== "module" && !scopeId.trim() ? "Choose where it applies" : scopeType === "tender" && !/^[0-9a-f-]{36}$/i.test(scopeId.trim()) ? "Choose the tender" : null,
    end: limited && !endDate ? "Tender-only and external access must end — choose a date" : endDate && endDate <= new Date().toISOString().slice(0, 10) ? "Choose a day after today" : null,
    value: maxValue && !(Number(maxValue) >= 0) ? "A number in euro, e.g. 250000" : null,
    reason: reason.trim().length < 3 ? "Write why (a few words)" : null,
  };
  const show = (k: keyof typeof errs) => (tried ? errs[k] : null);
  const dirty = !!(reason || maxValue || (!fixed && subjectId));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    setError(null);
    const payload = {
      userId: subjectType === "user" ? subjectId : null,
      teamId: subjectType === "team" ? subjectId : null,
      permissions: perms,
      scopeType,
      scopeId: scopeType === "module" ? moduleScope : scopeId.trim(),
      maxValue: maxValue === "" ? null : Number(maxValue),
      endDate: endDate || null,
      reason: reason.trim(),
    };
    const res = mode === "give" ? await giveAccess(payload) : await askForAccess({ id: requestId, ...payload });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(mode === "give" ? "Access given" : "Request sent — an administrator will decide");
    router.refresh();
    onClose();
  }

  return (
    <FormSheet
      title={mode === "give" ? "Give access" : "Ask for access"}
      description={mode === "give" ? "Only administrators can give access. It's written to the audit log." : "An administrator decides. You'll get a notification either way."}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={dirty}
      error={error}
      size="lg"
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} data-access-submit>
            {!busy && (mode === "give" ? <KeyRound aria-hidden /> : <Send aria-hidden />)} {mode === "give" ? "Give access" : "Send request"}
          </SheetSubmit>
        </>
      }
    >
      {!fixed && (
        <div className={cn("grid gap-3", teams.length > 0 && "sm:grid-cols-[auto_1fr]")}>
          {teams.length > 0 && <Field id="acc-subject-type" label="For" as="fieldset">
            <div className="flex gap-2">
              {(["user", "team"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={subjectType === t}
                  onClick={() => {
                    setSubjectType(t);
                    setSubjectId("");
                  }}
                  className={cn("h-11 rounded-lg border px-4 text-sm font-medium", subjectType === t ? "border-primary bg-primary/10 text-primary" : "bg-card")}
                >
                  {t === "user" ? "A person" : "A team"}
                </button>
              ))}
            </div>
          </Field>}
          <Field id="acc-subject" label={subjectType === "user" ? "Person" : "Team"} required error={show("subject")}>
            <NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)} data-access-subject>
              <option value="">Choose…</option>
              {(subjectType === "user" ? people : teams).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.kind && o.kind !== "staff" ? (o.kind === "external" ? " (external)" : " (tender-only)") : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}

      <Field id="acc-perms" label="What they can do" as="fieldset" required error={show("perms")}>
        <div className="grid gap-3 sm:grid-cols-2" data-access-perms>
          {PERMISSION_GROUPS.filter((g) => permissions.some((p) => p.group === g)).map((g) => (
            <div key={g} className="grid content-start gap-1">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</span>
              {permissions.filter((p) => p.group === g).map((p) => (
                <label key={p.key} className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-accent">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--primary)]"
                    checked={perms.includes(p.key)}
                    onChange={(e) => setPerms((cur) => (e.target.checked ? [...cur, p.key] : cur.filter((x) => x !== p.key)))}
                    value={p.key}
                  />
                  <span className="text-sm">{p.label}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="acc-scope-type" label="Where" required>
          <NativeSelect
            value={scopeType}
            onChange={(e) => {
              setScopeType(e.target.value as ScopeType);
              setScopeId("");
            }}
            data-access-scope
          >
            {scopes.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {scopeType === "module" && !limited && (
          <Field id="acc-module" label="Which module" required>
            <NativeSelect value={moduleId} onChange={(e) => setModuleId(e.target.value as ModuleScope)} data-access-module>
              {MODULE_SCOPES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {scopeType !== "module" && (
          <Field id="acc-scope-id" label={SCOPES.find((s) => s.key === scopeType)!.label.replace(/^One /, "").replace(/^./, (c) => c.toUpperCase())} required error={show("scope")}>
            {scopeChoices ? (
              <NativeSelect value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                <option value="">Choose…</option>
                {scopeChoices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input value={scopeId} onChange={(e) => setScopeId(e.target.value)} placeholder={scopeType === "tender" ? "Tender id" : "e.g. MEP, Fit-out"} />
            )}
          </Field>
        )}
        <Field id="acc-value" label="Value limit (€, excluding VAT)" hint="Leave empty for no limit." error={show("value")}>
          <Input inputMode="decimal" value={maxValue} onChange={(e) => setMaxValue(e.target.value.replace(/[^\d.]/g, ""))} placeholder="No limit" data-access-value />
        </Field>
        <Field id="acc-end" label="Ends" required={limited} hint={limited ? "Tender-only and external access always ends (90 days unless you change it)." : "Leave empty for no end date."} error={show("end")}>
          <Input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndTouched(true);
              setEndDate(e.target.value);
            }}
            data-access-end
          />
        </Field>
      </div>

      <Field id="acc-reason" label="Why" required error={show("reason")} hint="Kept with the access and in the audit log.">
        <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Pricing the Mater Dei MEP tender" data-access-reason />
      </Field>
    </FormSheet>
  );
}
