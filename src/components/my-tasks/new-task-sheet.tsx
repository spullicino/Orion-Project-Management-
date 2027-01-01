"use client";

import { Briefcase, Building2, FolderKanban } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { createGeneralTask, createProjectTaskQuick } from "@/app/(app)/my-tasks/general-actions";
import { Field, MoreOptions, useDirty, useValidation } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { QuickDate } from "@/components/forms/quick-date";
import { MultiSearchPicker, SearchPicker, type PickItem } from "@/components/forms/search-picker";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ROLE_LABEL } from "@/lib/auth/roles";
import { PRIORITIES } from "@/lib/board";
import { pushRecent } from "@/lib/recents";
import { fieldErrors } from "@/lib/validation/field-errors";
import { generalTaskCreateSchema, quickProjectTaskSchema } from "@/lib/validation/general-tasks";
import type { Priority } from "@/types/board";
import type { PickClient, PickPerson, PickProject } from "./general-task-sheet";
import { AppliedTemplateNote, UseTemplateButton, useTemplateLink } from "@/components/templates/template-picker";
import { Button } from "@/components/ui/button";
import { keepPerson, maltaToday, parseBody, resolveRelDate, summarize, type Summary, type TaskBody, type TemplateRow } from "@/lib/templates/model";

/**
 * New task — the one create pattern. What, which project (inherited when opened from a project, or
 * none for a general task), who (search, recent first), when (Today / Tomorrow / No date).
 * Priority, client and details are under More options.
 */
export function NewTaskSheet({
  onClose,
  onCreated,
  people,
  clients,
  projects,
  initialProject = null,
}: {
  onClose: () => void;
  onCreated: () => void;
  people: PickPerson[];
  clients: PickClient[];
  projects: PickProject[];
  /** Opened from inside a project (+ Create → Task there): the task goes in it. */
  initialProject?: string | null;
}) {
  const router = useRouter();
  const first = projects.find((p) => p.id === initialProject) ?? null;
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState<string | null>(first?.id ?? null);
  const [groupId, setGroupId] = useState(first?.groups[0]?.id ?? "");
  const [assignees, setAssignees] = useState<string[]>([]);
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [clientId, setClientId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Checklist steps to add with the task (from a template, or typed here). */
  const [steps, setSteps] = useState<string[]>([]);
  const [newStep, setNewStep] = useState("");
  const [applied, setApplied] = useState<{ name: string; summary: Summary } | null>(null);
  /** Chosen here, so a double tap or a retry after a lost answer adds the task once (Prompt 21). */
  const [taskId] = useState(() => crypto.randomUUID());

  const project = projects.find((p) => p.id === projectId) ?? null;
  const pickable = project ? people.filter((p) => project.memberIds.includes(p.id)) : people;
  const peopleItems: PickItem[] = pickable.map((p) => ({ id: p.id, label: p.name, sub: ROLE_LABEL[p.role], person: true }));
  const projectItems: PickItem[] = projects.map((p) => ({ id: p.id, label: p.name, icon: FolderKanban }));
  const clientItems: PickItem[] = clients.map((c) => ({ id: c.id, label: c.name, icon: Building2 }));

  const chooseProject = (id: string | null) => {
    const next = projects.find((p) => p.id === id) ?? null;
    setProjectId(id);
    setGroupId(next?.groups[0]?.id ?? "");
    // Only people on that project can be given its tasks.
    if (next) setAssignees((a) => a.filter((x) => next.memberIds.includes(x)));
  };

  /**
   * A task template fills the name, details, priority, due date (worked out in Malta time), checklist and
   * who — only if that person can be given this task here; otherwise left blank with a note (never named).
   * The project stays as chosen. Nothing is created until "Add to project" / "Create and assign".
   */
  function applyTemplate(t: TemplateRow) {
    const p = parseBody("task", t.body);
    if (!p.ok) return void toast.error(p.error);
    const b = p.body as TaskBody;
    setTitle(b.title);
    setDescription(b.description);
    setPriority(b.priority);
    setDue(resolveRelDate(b.due, maltaToday()) ?? "");
    setSteps(b.checklist);
    const who = keepPerson(b.assignee_id, pickable.map((x) => x.id));
    setAssignees(who ? [who] : []);
    setApplied({ name: t.name, summary: summarize("task", t.body, { people: new Map(pickable.map((x) => [x.id, x.name])) }) });
  }
  useTemplateLink("task", applyTemplate);

  const common = { id: taskId, checklist: steps, title, description: description || null, due_date: due || null, priority, assignee_ids: assignees };
  const parsed = project ? quickProjectTaskSchema.safeParse({ ...common, project_id: project.id, group_id: groupId }) : generalTaskCreateSchema.safeParse({ ...common, client_id: clientId });
  const errors: Record<string, string> = parsed.success ? {} : fieldErrors(parsed.error);
  if (project && !groupId) errors.group_id = "Choose the group it goes in";
  const v = useValidation(errors);
  const dirty = useDirty({ title, projectId, assignees, due, priority, clientId, description });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!v.check()) return;
    setBusy(true);
    try {
      if (project) {
        const res = await createProjectTaskQuick({ ...common, project_id: project.id, group_id: groupId });
        if (!res.ok) return setFormError(res.error);
        const opened = res.data!;
        toast.success(`Task added to ${project.name}`, { action: { label: "Open", onClick: () => router.push(`/projects/${opened.project_id}/board?task=${opened.id}`) } });
        pushRecent("projects", project.id);
      } else {
        const res = await createGeneralTask({ ...common, client_id: clientId });
        if (!res.ok) return setFormError(res.error);
        toast.success(`Task given to ${assignees.length} ${assignees.length === 1 ? "person" : "people"}`);
      }
      if (assignees.length) pushRecent("people", assignees);
      onCreated();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormSheet
      title="New task"
      description={project ? `A task on ${project.name}'s board.` : "A general task — not linked to a project — given to colleagues."}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={dirty}
      error={formError}
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} data-create-submit>
            {project ? "Add to project" : "Create and assign"}
          </SheetSubmit>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <UseTemplateButton kind="task" known={{ people: new Map(pickable.map((x) => [x.id, x.name])) }} onApply={applyTemplate} />
        <span className="text-sm text-muted-foreground">Tasks you set up often.</span>
      </div>
      {applied && <AppliedTemplateNote name={applied.name} summary={applied.summary} onClear={() => setApplied(null)} />}
      <Field id="nt-title" label="What needs doing?" required error={v.error("title")} onTouched={() => v.touch("title")}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="e.g. Chase ABC Ltd for an update on the tender" autoFocus />
      </Field>
      {projects.length > 0 && (
        <div className={project ? "grid gap-4 sm:grid-cols-2" : "grid gap-4"}>
          <Field id="nt-project" label="Project">
            <SearchPicker
              items={projectItems}
              value={projectId}
              onChange={chooseProject}
              placeholder="No project — general task"
              noneLabel="No project — a general task"
              title="Which project?"
              searchPlaceholder="Find a project"
              recentKey="projects"
              icon={project ? FolderKanban : Briefcase}
            />
          </Field>
          {project && (
            <Field id="nt-group" label="Group" required error={v.error("group_id")}>
              <NativeSelect value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                {project.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
        </div>
      )}
      <Field
        id="nt-assignees"
        label="Who should do it?"
        required={!project}
        error={v.error("assignee_ids")}
        hint={project ? `Only people on ${project.name} — optional for a project task.` : "Search by name — one or more people."}
      >
        <MultiSearchPicker items={peopleItems} value={assignees} onChange={setAssignees} placeholder="Choose people" title="Who should do it?" searchPlaceholder="Find a colleague" recentKey="people" emptyText={project ? "Nobody is on this project yet — add people in its Settings." : undefined} />
      </Field>
      <Field id="nt-due" label="Due" error={v.error("due_date")}>
        <QuickDate value={due} onChange={setDue} label="Due date" />
      </Field>
      <Field id="nt-steps" label="Checklist" as="fieldset" hint="Optional — steps to tick off.">
        <div className="grid gap-2">
          {steps.length > 0 && (
            <ul className="grid gap-1" data-new-task-steps>
              {steps.map((s, i) => (
                <li key={`${i}-${s}`} className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm">
                  <span className="flex-1">{s}</span>
                  <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Remove step ${s}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                    <X aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input
              value={newStep}
              onChange={(e) => setNewStep(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newStep.trim()) {
                  e.preventDefault();
                  setSteps([...steps, newStep.trim()].slice(0, 50));
                  setNewStep("");
                }
              }}
              placeholder="Add a step"
              aria-label="Add a checklist step"
              maxLength={300}
            />
            <Button type="button" variant="outline" className="h-11" disabled={!newStep.trim()} onClick={() => (setSteps([...steps, newStep.trim()].slice(0, 50)), setNewStep(""))}>
              <Plus aria-hidden /> Add
            </Button>
          </div>
        </div>
      </Field>
      <MoreOptions summary={[`${PRIORITIES.find((p) => p.value === priority)?.label} priority`, clientId ? clients.find((c) => c.id === clientId)?.name : null, description ? "details" : null].filter(Boolean).join(" · ")}>
        <Field id="nt-priority" label="Priority">
          <NativeSelect value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {!project && clients.length > 0 && (
          <Field id="nt-client" label="Client">
            <SearchPicker items={clientItems} value={clientId} onChange={setClientId} placeholder="No client" title="Which client?" searchPlaceholder="Find a client" recentKey="customers" icon={Building2} />
          </Field>
        )}
        <Field id="nt-details" label="Details" error={v.error("description")}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={8000} placeholder="e.g. Call Mr Borg, ask if they reviewed our revised price." />
        </Field>
      </MoreOptions>
    </FormSheet>
  );
}
