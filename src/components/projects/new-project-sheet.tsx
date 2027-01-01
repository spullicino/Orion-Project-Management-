"use client";

import { Building2, LayoutTemplate } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createProject } from "@/app/(app)/projects/actions";
import { Field, MoreOptions, useDirty, useValidation } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { MultiSearchPicker, SearchPicker, type PickItem } from "@/components/forms/search-picker";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { todayISO } from "@/lib/board";
import type { CustomerOption } from "@/lib/data/projects";
import { pushRecent } from "@/lib/recents";
import { fullName } from "@/lib/utils";
import { createProjectSchema } from "@/lib/validation/projects";
import { fieldErrors } from "@/lib/validation/field-errors";
import { ColorPicker } from "./color-picker";
import { AppliedTemplateNote, UseTemplateButton, useTemplateLink } from "@/components/templates/template-picker";
import { parseBody, resolveRelDate, summarize, type ProjectBody, type RelDate, type Summary, type TemplateRow } from "@/lib/templates/model";

type Person = { id: string; first_name: string; last_name: string; email: string; avatar_src: string | null; role: string };
type Source = { id: string; name: string; is_template: boolean };

/**
 * New project — the one create pattern (window on computers, bottom sheet on phones, Create always on
 * screen). Essentials first: name, customer, dates (starts today), who works on it. Template, code,
 * colour and description are under More options.
 */
export function NewProjectSheet({ customers, people, sources, meId }: { customers: CustomerOption[]; people: Person[]; sources: Source[]; meId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [newClient, setNewClient] = useState<string | null>(null);
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [color, setColor] = useState("#2d57a3");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Chosen here: a double tap or a retry makes one project (Prompt 21). */
  const [projectId] = useState(() => crypto.randomUUID());
  const [template, setTemplate] = useState<{ id: string; name: string; summary: Summary; length: RelDate | null } | null>(null);

  const customerItems: PickItem[] = customers.map((c) => ({ id: c.id, label: c.name, sub: c.kind === "person" ? "Private person" : null, icon: Building2 }));
  const peopleItems: PickItem[] = people.filter((p) => p.id !== meId).map((p) => ({ id: p.id, label: fullName(p), sub: p.role.charAt(0).toUpperCase() + p.role.slice(1), person: true, avatarSrc: p.avatar_src, keywords: p.email }));
  const sourceItems: PickItem[] = sources.map((s) => ({ id: s.id, label: s.name, sub: "Copy of a project", icon: LayoutTemplate }));
  const known = { people: new Map(people.map((p) => [p.id, fullName(p)])) };

  /**
   * A project template fills the description, colour and end date (from its length, counted from the start
   * date here), and adds the people named on its tasks to "Who works on it?" — only people who can be
   * chosen here; anyone else is left out, with a note. The customer, name and dates are never in a template.
   * Its sections and tasks are added when Create project is pressed.
   */
  function applyTemplate(t: TemplateRow) {
    const p = parseBody("project", t.body);
    if (!p.ok) return void toast.error(p.error);
    const b = p.body as ProjectBody;
    if (b.description) setDescription(b.description);
    if (b.color) setColor(b.color);
    setEnd(resolveRelDate(b.length, start || todayISO()) ?? "");
    const named = new Set(b.sections.flatMap((s) => s.tasks.map((x) => x.assignee_id)).filter((id): id is string => !!id && known.people.has(id) && id !== meId));
    if (named.size) setMembers((m) => [...new Set([...m, ...named])]);
    setSourceId(null);
    setTemplate({ id: t.id, name: t.name, summary: summarize("project", t.body, known), length: b.length });
  }
  useTemplateLink("project", applyTemplate);
  const close = () => router.push("/projects");

  const values = {
      name,
      code,
      description,
      customer_id: newClient !== null ? null : customerId,
      new_client_name: newClient,
      start_date: start,
      end_date: end,
      color,
      status: "active",
      source_id: sourceId,
      member_ids: members,
      id: projectId,
      template_id: template?.id ?? null,
  };
  // Worked out on every render: a message goes as soon as the field is right.
  const parsed = createProjectSchema.safeParse(values);
  const errors: Record<string, string> = parsed.success ? {} : fieldErrors(parsed.error);
  if (newClient !== null && !newClient.trim()) errors.new_client_name = "Write the new customer's name";
  const v = useValidation(errors);
  const dirty = useDirty({ name, customerId, newClient, start, end, members, sourceId, code, color, description });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!v.check()) return;
    setBusy(true);
    const res = await createProject(values);
    setBusy(false);
    // Nothing typed is lost on an error: the form stays as it is.
    if (!res.ok) return setFormError(res.error);
    if (members.length) pushRecent("people", members);
    if (customerId) pushRecent("customers", customerId);
    toast.success("Project created");
    router.push(`/projects/${res.data!.id}/board`);
  }

  const err = v.error;
  return (
    <FormSheet
      title="New project"
      description="You're added to it automatically. Everything can be changed later in its Settings."
      onClose={close}
      onSubmit={submit}
      busy={busy}
      dirty={dirty}
      size="lg"
      error={formError}
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} data-create-submit>
            Create project
          </SheetSubmit>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <UseTemplateButton kind="project" known={known} onApply={applyTemplate} />
        <span className="text-sm text-muted-foreground">Start with sections, tasks and checklists you use often.</span>
      </div>
      {template && <AppliedTemplateNote name={template.name} summary={template.summary} onClear={() => setTemplate(null)} />}
      <div className="grid gap-4 md:grid-cols-2 md:gap-x-6">
        <div className="grid content-start gap-4">
          <Field id="np-name" label="Project name" required error={err("name")} onTouched={() => v.touch("name")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder="e.g. Sliema Apartment Refurbishment" autoFocus />
          </Field>
          <Field id="np-customer" label="Customer" hint={newClient === null ? "Optional. Search by name, or add a new one." : undefined} error={err("customer_id")}>
            <SearchPicker
              items={customerItems}
              value={newClient !== null ? null : customerId}
              onChange={(id) => {
                setCustomerId(id);
                setNewClient(null);
              }}
              placeholder={newClient !== null ? "New customer (below)" : "Choose a customer"}
              title="Choose a customer"
              searchPlaceholder="Find a customer"
              recentKey="customers"
              icon={Building2}
              addNew={{ label: "New customer", onAdd: (typed) => (setCustomerId(null), setNewClient(typed)) }}
            />
          </Field>
          {newClient !== null && (
            <Field id="np-new-client" label="New customer's name" required error={err("new_client_name")} onTouched={() => v.touch("new_client_name")} hint="Added to the customer list — Aftersales can add their contacts and sites.">
              <Input value={newClient} onChange={(e) => setNewClient(e.target.value)} maxLength={160} autoFocus />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field id="np-start" label="Start date" error={err("start_date")}>
              <Input
                type="date"
                value={start}
                onChange={(e) => {
                  const next = e.target.value;
                  // The template's end date follows the start date (unless it was changed by hand).
                  if (template?.length && next && end === resolveRelDate(template.length, start || todayISO())) setEnd(resolveRelDate(template.length, next) ?? "");
                  setStart(next);
                }}
              />
            </Field>
            <Field id="np-end" label="End date" error={err("end_date")} onTouched={() => v.touch("end_date")}>
              <Input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
        </div>
        <Field id="np-members" label="Who works on it?" hint="Optional — search by name. You can add people later in Settings." error={err("member_ids")}>
          <MultiSearchPicker items={peopleItems} value={members} onChange={setMembers} placeholder="Add people" title="Who works on this project?" searchPlaceholder="Find a colleague" recentKey="people" />
        </Field>
      </div>

      <MoreOptions summary={[sourceId ? `copy of ${sourceItems.find((s) => s.id === sourceId)?.label}` : null, code || null].filter(Boolean).join(" · ") || "copy a project, code, colour, description"}>
        {sources.length > 0 && !template && (
          <Field id="np-source" label="Copy an existing project" hint="Copies its groups, tasks, statuses and checklists. Dates move to the new start date. (For a reusable starting point, use a template.)">
            <SearchPicker items={sourceItems} value={sourceId} onChange={setSourceId} placeholder="A blank project" title="Copy which project?" searchPlaceholder="Find a project" icon={LayoutTemplate} />
          </Field>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <Field id="np-code" label="Project code" error={err("code")}>
            <Input value={code} onChange={(e) => setCode(e.target.value)} maxLength={40} placeholder="e.g. SLM-014" />
          </Field>
          <Field id="np-color" label="Colour" as="fieldset">
            <ColorPicker value={color} onChange={setColor} />
          </Field>
        </div>
        <Field id="np-description" label="Description" error={err("description")}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={8000} rows={3} placeholder="Scope, site address, key contacts…" />
        </Field>
      </MoreOptions>
    </FormSheet>
  );
}
