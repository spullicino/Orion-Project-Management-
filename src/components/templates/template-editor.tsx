"use client";

import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { saveTemplate, templateLookups, type TemplateLookups } from "@/app/(app)/templates/actions";
import { Field } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { newId } from "@/lib/templates/client";
import {
  KIND_LABEL,
  WEEKDAYS,
  parseBody,
  relDateText,
  type DailyBody,
  type MaterialBody,
  type ProjectBody,
  type RelDate,
  type TaskBody,
  type TemplateItemRow,
  type TemplateKind,
  type TemplateScope,
  type TemplateTaskLine,
  type TicketBody,
} from "@/lib/templates/model";
import { cn } from "@/lib/utils";

/* eslint-disable @typescript-eslint/no-explicit-any -- the body is checked by its kind's schema before saving */

export type EditorStart = { id?: string; kind: TemplateKind; scope?: TemplateScope; name: string; note?: string | null; body: unknown; fromRecord?: string };

const PRESET_DAYS = [0, 1, 2, 3, 5, 7, 10, 14, 21, 28, 30, 60, 90];

/** A relative date: "No date", "Same day", "+3 days", "Next Monday" … or any number of days. */
export function RelDateInput({ id, value, onChange, label }: { id?: string; value: RelDate | null; onChange: (v: RelDate | null) => void; label: string }) {
  const code = !value ? "none" : "in_days" in value ? (PRESET_DAYS.includes(value.in_days) ? `d:${value.in_days}` : "custom") : `w:${value.next_weekday}`;
  return (
    <div className="flex gap-2">
      <NativeSelect
        id={id}
        aria-label={label}
        value={code}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "none") onChange(null);
          else if (v === "custom") onChange({ in_days: value && "in_days" in value ? value.in_days : 4 });
          else if (v.startsWith("d:")) onChange({ in_days: Number(v.slice(2)) });
          else onChange({ next_weekday: Number(v.slice(2)) });
        }}
      >
        <option value="none">No date</option>
        {PRESET_DAYS.map((d) => (
          <option key={d} value={`d:${d}`}>
            {relDateText({ in_days: d })}
          </option>
        ))}
        {WEEKDAYS.map((w, i) => (
          <option key={w} value={`w:${i + 1}`}>
            Next {w}
          </option>
        ))}
        <option value="custom">Other number of days…</option>
      </NativeSelect>
      {code === "custom" && value && "in_days" in value && (
        <Input type="number" inputMode="numeric" min={0} max={730} value={value.in_days} onChange={(e) => onChange({ in_days: Math.max(0, Math.min(730, Math.round(Number(e.target.value) || 0))) })} aria-label={`${label}: number of days`} className="w-24" />
      )}
    </div>
  );
}

function ChecklistInput({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <Textarea
      id={id}
      rows={Math.min(8, Math.max(3, value.length + 1))}
      value={value.join("\n")}
      onChange={(e) => onChange(e.target.value.split("\n").map((s) => s.replace(/^\s*[-•]\s*/, "")).slice(0, 50))}
      placeholder={"One step per line, e.g.\nIsolate supply\nTest RCDs"}
    />
  );
}

const cleanSteps = (v: string[]) => v.map((s) => s.trim()).filter(Boolean);

/** A person, or (project templates) the kind of person a task needs. One change at a time: both are set together. */
function PersonSelect({ id, value, onChange, people, roles = false, role }: { id: string; value: string | null; onChange: (v: string | null, role?: "technician" | "manager" | null) => void; people: TemplateLookups["people"]; roles?: boolean; role?: string | null }) {
  const known = !value || people.some((p) => p.id === value);
  const code = value ? `p:${value}` : role ? `r:${role}` : "";
  return (
    <NativeSelect
      id={id}
      value={code}
      onChange={(e) => {
        const v = e.target.value;
        if (v.startsWith("p:")) onChange(v.slice(2), null);
        else if (v.startsWith("r:")) onChange(null, v.slice(2) as "technician" | "manager");
        else onChange(null, null);
      }}
    >
      <option value="">Nobody yet (choose when it&apos;s used)</option>
      {roles && (
        <optgroup label="A kind of person (chosen on the board)">
          <option value="r:technician">A technician</option>
          <option value="r:manager">A manager</option>
        </optgroup>
      )}
      <optgroup label="A person">
        {!known && <option value={code}>Someone not available to you</option>}
        {people.map((p) => (
          <option key={p.id} value={`p:${p.id}`}>
            {p.name}
          </option>
        ))}
      </optgroup>
    </NativeSelect>
  );
}

function ItemRows({ rows, onChange, prefix, note = true }: { rows: TemplateItemRow[]; onChange: (r: TemplateItemRow[]) => void; prefix: string; note?: boolean }) {
  const set = (i: number, patch: Partial<TemplateItemRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="grid gap-3">
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 rounded-xl border p-3" data-template-item={i}>
          <div className="flex gap-2">
            <Input value={r.name} onChange={(e) => set(i, { name: e.target.value, product_id: null })} placeholder="Item, e.g. 2.5mm² cable" aria-label={`${prefix} ${i + 1}`} maxLength={200} className="flex-1" />
            <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`Remove ${prefix.toLowerCase()} ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
              <Trash2 aria-hidden />
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Input type="number" inputMode="decimal" min={0} step="any" value={r.quantity} onChange={(e) => set(i, { quantity: Number(e.target.value) })} aria-label={`Quantity for ${prefix.toLowerCase()} ${i + 1}`} className="w-24" />
            <Input value={r.unit} onChange={(e) => set(i, { unit: e.target.value })} aria-label={`Unit for ${prefix.toLowerCase()} ${i + 1}`} placeholder="pcs" maxLength={20} className="w-24" />
            {note && <Input value={r.note} onChange={(e) => set(i, { note: e.target.value })} aria-label={`Note for ${prefix.toLowerCase()} ${i + 1}`} placeholder="Note (optional)" maxLength={300} className="min-w-40 flex-1" />}
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" className="h-11 justify-self-start" onClick={() => onChange([...rows, { name: "", quantity: 1, unit: "pcs", note: "", product_id: null }])}>
        <Plus aria-hidden /> Add {prefix.toLowerCase()}
      </Button>
    </div>
  );
}

function TaskLineEditor({ line, onChange, onRemove, people, index, open, onToggle }: { line: TemplateTaskLine; onChange: (l: TemplateTaskLine) => void; onRemove: () => void; people: TemplateLookups["people"]; index: string; open: boolean; onToggle: () => void }) {
  const set = (p: Partial<TemplateTaskLine>) => onChange({ ...line, ...p });
  return (
    <li className="rounded-xl border bg-card" data-template-task={line.title || "new"}>
      <div className="flex items-center gap-1 p-1">
        <Input value={line.title} onChange={(e) => set({ title: e.target.value })} placeholder="Task name" aria-label={`Task ${index} name`} maxLength={300} className="flex-1 border-0 shadow-none" />
        <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-expanded={open} aria-label={`Task ${index} details`} onClick={onToggle}>
          <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`Remove task ${index}`} onClick={onRemove}>
          <Trash2 aria-hidden />
        </Button>
      </div>
      {!open && (line.due || line.checklist.length || line.assignee_id || line.assignee_role) ? (
        <p className="px-3 pb-2 text-xs text-muted-foreground">
          {[line.due ? `Due ${relDateText(line.due).toLowerCase()} after start` : null, line.checklist.length ? `${line.checklist.length} steps` : null, line.assignee_role ? `needs a ${line.assignee_role}` : line.assignee_id ? "person chosen" : null].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {open && (
        <div className="grid gap-3 border-t p-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id={`tl-${index}-prio`} label="Priority">
              <NativeSelect value={line.priority} onChange={(e) => set({ priority: e.target.value as TemplateTaskLine["priority"] })}>
                {["low", "medium", "high", "critical"].map((p) => (
                  <option key={p} value={p}>
                    {p[0].toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id={`tl-${index}-start`} label="Starts (after the project start)">
              <RelDateInput value={line.start} onChange={(v) => set({ start: v })} label={`Task ${index} start`} />
            </Field>
            <Field id={`tl-${index}-due`} label="Due (after the project start)">
              <RelDateInput value={line.due} onChange={(v) => set({ due: v })} label={`Task ${index} due`} />
            </Field>
          </div>
          <Field id={`tl-${index}-who`} label="Who">
            <PersonSelect id={`tl-${index}-who`} value={line.assignee_id} onChange={(v, r) => set({ assignee_id: v, assignee_role: r ?? null })} people={people} roles role={line.assignee_role} />
          </Field>
          <Field id={`tl-${index}-desc`} label="Description">
            <Textarea value={line.description} onChange={(e) => set({ description: e.target.value })} rows={2} maxLength={8000} />
          </Field>
          <Field id={`tl-${index}-steps`} label="Checklist">
            <ChecklistInput id={`tl-${index}-steps`} value={line.checklist} onChange={(v) => set({ checklist: v })} />
          </Field>
        </div>
      )}
    </li>
  );
}

function ProjectEditor({ body, set, people }: { body: ProjectBody; set: (b: ProjectBody) => void; people: TemplateLookups["people"] }) {
  const [openTask, setOpenTask] = useState<string | null>(null);
  const setSection = (i: number, patch: Partial<ProjectBody["sections"][number]>) => set({ ...body, sections: body.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <div className="grid gap-4">
      <Field id="tp-desc" label="Project description" hint="Scope, standard notes… No customer or site details — those are chosen when it's used.">
        <Textarea value={body.description} onChange={(e) => set({ ...body, description: e.target.value })} rows={3} maxLength={8000} />
      </Field>
      <Field id="tp-length" label="Project length" hint="The end date is worked out from the start date chosen when it's used.">
        <RelDateInput id="tp-length" value={body.length} onChange={(v) => set({ ...body, length: v })} label="Project length" />
      </Field>
      <div className="grid gap-4">
        {body.sections.map((s, i) => (
          <section key={i} className="grid gap-2 rounded-2xl border bg-muted/30 p-3" data-template-section={s.name || "new"}>
            <div className="flex gap-2">
              <Input value={s.name} onChange={(e) => setSection(i, { name: e.target.value })} placeholder="Section name, e.g. First fix" aria-label={`Section ${i + 1} name`} maxLength={120} className="flex-1 font-medium" />
              <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`Remove section ${i + 1}`} onClick={() => set({ ...body, sections: body.sections.filter((_, j) => j !== i) })}>
                <Trash2 aria-hidden />
              </Button>
            </div>
            <ul className="grid gap-2">
              {s.tasks.map((t, k) => (
                <TaskLineEditor
                  key={k}
                  index={`${i + 1}.${k + 1}`}
                  line={t}
                  people={people}
                  open={openTask === `${i}.${k}`}
                  onToggle={() => setOpenTask((o) => (o === `${i}.${k}` ? null : `${i}.${k}`))}
                  onChange={(l) => setSection(i, { tasks: s.tasks.map((x, j) => (j === k ? l : x)) })}
                  onRemove={() => setSection(i, { tasks: s.tasks.filter((_, j) => j !== k) })}
                />
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              className="h-11 justify-self-start"
              onClick={() => {
                setSection(i, { tasks: [...s.tasks, { title: "", description: "", priority: "medium", start: null, due: null, checklist: [], assignee_id: null, assignee_role: null }] });
                setOpenTask(`${i}.${s.tasks.length}`);
              }}
            >
              <Plus aria-hidden /> Add task
            </Button>
          </section>
        ))}
        <Button type="button" variant="outline" className="h-11 justify-self-start" onClick={() => set({ ...body, sections: [...body.sections, { name: "", color: null, tasks: [] }] })}>
          <Plus aria-hidden /> Add section
        </Button>
      </div>
    </div>
  );
}

/**
 * Create or edit a template (the library, or "Save as template" from a record — then prefilled with what
 * would be kept, for review). The database also refuses customers, sites, projects, real dates, photos…
 */
export function TemplateEditor({ start, onClose, onSaved }: { start: EditorStart; onClose: () => void; onSaved?: (id: string) => void }) {
  const kind = start.kind;
  const editing = !!start.id;
  const [id] = useState(() => start.id ?? newId());
  const [name, setName] = useState(start.name);
  const [note, setNote] = useState(start.note ?? "");
  const [scope, setScope] = useState<TemplateScope>(start.scope ?? "personal");
  const [body, setBody] = useState<any>(() => {
    const p = parseBody(kind, start.body);
    return p.ok ? p.body : start.body;
  });
  const [look, setLook] = useState<TemplateLookups | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    templateLookups()
      .then((l) => alive && setLook(l))
      .catch(() => alive && setError("Couldn't load colleagues — check your signal."));
    return () => {
      alive = false;
    };
  }, []);
  const people = look?.people ?? [];
  const canCompany = !!look?.rights[kind].company;

  const clean = (): unknown => {
    if (kind === "task") return { ...body, checklist: cleanSteps(body.checklist) };
    if (kind === "project") return { ...body, sections: (body as ProjectBody).sections.map((s) => ({ ...s, tasks: s.tasks.map((t) => ({ ...t, checklist: cleanSteps(t.checklist) })) })) };
    if (kind === "daily_update" || kind === "material_request") {
      const key = kind === "daily_update" ? "materials" : "items";
      return { ...body, [key]: (body[key] as TemplateItemRow[]).filter((r) => r.name.trim()) };
    }
    return body;
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const b = clean();
    const p = parseBody(kind, b);
    if (!name.trim()) return setError("Give the template a name");
    if (!p.ok) return setError(p.error);
    setBusy(true);
    const res = await saveTemplate({ id, kind, scope, name, note: note || null, body: p.body }).catch(() => ({ ok: false as const, error: "Couldn't reach the server — check your signal and try again." }));
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(editing ? "Template saved" : scope === "company" ? "Company template saved — everyone who can use it will see it" : "Saved to My templates");
    onSaved?.(id);
    onClose();
  }

  return (
    <FormSheet
      title={editing ? `Edit ${KIND_LABEL[kind].one.toLowerCase()} template` : start.fromRecord ? "Save as template" : `New ${KIND_LABEL[kind].one.toLowerCase()} template`}
      description={start.fromRecord ? "Only what's shown here is kept. Customers, sites, projects, real dates, photos, files and comments are never copied." : "Fills the form when it's used — people still check it and press Create themselves."}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty
      size={kind === "project" ? "lg" : "md"}
      error={error}
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} data-template-save>
            Save template
          </SheetSubmit>
        </>
      }
    >
      <div className="grid gap-4" data-template-editor={kind}>
        <Field id="te-name" label="Template name" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Commissioning check" />
        </Field>
        <Field id="te-note" label="Note for whoever uses it" hint="Optional — when to use it.">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <Field id="te-scope" label="Who can use it" as="fieldset" hint={editing ? "Can't be changed — duplicate it to copy it elsewhere." : undefined}>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["personal", "company"] as const).map((s) => {
              const disabled = editing ? s !== scope : s === "company" && !canCompany;
              return (
                <label key={s} className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3", scope === s && "border-primary bg-primary/5", disabled && "cursor-not-allowed opacity-60")}>
                  <input type="radio" name="te-scope" className="mt-1 size-5 accent-[var(--primary)]" checked={scope === s} disabled={disabled} onChange={() => setScope(s)} data-template-scope={s} />
                  <span className="grid text-sm">
                    <span className="font-medium">{s === "personal" ? "Just me" : "Everyone (company)"}</span>
                    <span className="text-muted-foreground">{s === "personal" ? "In My templates — nobody else sees it." : canCompany || editing ? "Everyone who can create these can use it." : "Managers only."}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </Field>

        {kind === "task" && (
          <>
            <Field id="tt-title" label="Task name" required>
              <Input value={(body as TaskBody).title} onChange={(e) => setBody({ ...body, title: e.target.value })} maxLength={300} />
            </Field>
            <Field id="tt-desc" label="Description">
              <Textarea value={(body as TaskBody).description} onChange={(e) => setBody({ ...body, description: e.target.value })} rows={3} maxLength={8000} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="tt-prio" label="Priority">
                <NativeSelect value={(body as TaskBody).priority} onChange={(e) => setBody({ ...body, priority: e.target.value })}>
                  {["low", "medium", "high", "critical"].map((p) => (
                    <option key={p} value={p}>
                      {p[0].toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="tt-due" label="Due" hint="Counted from the day it's used (Malta time).">
                <RelDateInput id="tt-due" value={(body as TaskBody).due} onChange={(v) => setBody({ ...body, due: v })} label="Due" />
              </Field>
            </div>
            <Field id="tt-who" label="Assign to" hint="Left blank if that person can't be chosen when it's used.">
              <PersonSelect id="tt-who" value={(body as TaskBody).assignee_id} onChange={(v) => setBody({ ...body, assignee_id: v })} people={people} />
            </Field>
            <Field id="tt-steps" label="Checklist">
              <ChecklistInput id="tt-steps" value={(body as TaskBody).checklist} onChange={(v) => setBody({ ...body, checklist: v })} />
            </Field>
          </>
        )}

        {kind === "ticket" && (
          <>
            <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">The client, site and contact are always chosen when the ticket is made — a template never holds them.</p>
            <Field id="tk-subject" label="Subject">
              <Input value={(body as TicketBody).subject} onChange={(e) => setBody({ ...body, subject: e.target.value })} maxLength={300} placeholder="e.g. No heating" />
            </Field>
            <Field id="tk-report" label="What's usually reported" hint="Starter text or questions to ask — no client names or addresses.">
              <Textarea value={(body as TicketBody).report} onChange={(e) => setBody({ ...body, report: e.target.value })} rows={4} maxLength={20000} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="tk-prio" label="Priority" hint="Sets the response and fix times (SLA).">
                <NativeSelect value={(body as TicketBody).priority} onChange={(e) => setBody({ ...body, priority: e.target.value })}>
                  {["low", "normal", "high", "urgent"].map((p) => (
                    <option key={p} value={p}>
                      {p[0].toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="tk-cat" label="Problem type">
                <NativeSelect value={(body as TicketBody).category_id ?? ""} onChange={(e) => setBody({ ...body, category_id: e.target.value || null })}>
                  <option value="">None</option>
                  {(look?.categories ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <Field id="tk-who" label="Owner">
              <PersonSelect id="tk-who" value={(body as TicketBody).assignee_id} onChange={(v) => setBody({ ...body, assignee_id: v })} people={people} />
            </Field>
          </>
        )}

        {kind === "daily_update" && (
          <>
            <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">The project, date, hours and photos always come from the update being written.</p>
            <Field id="td-work" label="Work done (starter text)">
              <Textarea value={(body as DailyBody).work_done} onChange={(e) => setBody({ ...body, work_done: e.target.value })} rows={4} maxLength={8000} placeholder={"e.g.\n- Containment installed on level …\n- Tested …"} />
            </Field>
            <Field id="td-issues" label="Issues & delays (starter text)">
              <Textarea value={(body as DailyBody).issues} onChange={(e) => setBody({ ...body, issues: e.target.value })} rows={2} maxLength={4000} />
            </Field>
            <Field id="td-mat" label="Materials needed" as="fieldset" hint="Rows to start from — the needed-by date is chosen in the update.">
              <ItemRows rows={(body as DailyBody).materials} onChange={(r) => setBody({ ...body, materials: r })} prefix="Material" note={false} />
            </Field>
          </>
        )}

        {kind === "material_request" && (
          <>
            <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">The project is always chosen, and the needed-by date confirmed, when the request is made.</p>
            <Field id="tm-items" label="Items" as="fieldset" required>
              <ItemRows rows={(body as MaterialBody).items} onChange={(r) => setBody({ ...body, items: r })} prefix="Item" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="tm-needed" label="Usually needed" hint="Shown as a real date to confirm.">
                <RelDateInput id="tm-needed" value={(body as MaterialBody).needed_in} onChange={(v) => setBody({ ...body, needed_in: v })} label="Usually needed" />
              </Field>
              <Field id="tm-urgent" label="Urgent" as="fieldset">
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={(body as MaterialBody).urgent} onChange={(e) => setBody({ ...body, urgent: e.target.checked })} />
                  <span className="text-sm">Mark as urgent</span>
                </label>
              </Field>
            </div>
            <Field id="tm-note" label="Delivery notes">
              <Textarea value={(body as MaterialBody).delivery_note} onChange={(e) => setBody({ ...body, delivery_note: e.target.value })} rows={2} maxLength={1000} />
            </Field>
          </>
        )}

        {kind === "project" && <ProjectEditor body={body as ProjectBody} set={setBody} people={people} />}
      </div>
    </FormSheet>
  );
}
