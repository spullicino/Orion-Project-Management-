"use client";

import { Briefcase, Building2, FolderKanban } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createGeneralTask, createProjectTaskQuick } from "@/app/(app)/my-tasks/general-actions";
import { Field, focusFirstError, MoreOptions } from "@/components/forms/field";
import { FormSheet, SheetSubmit } from "@/components/forms/form-sheet";
import { QuickDate } from "@/components/forms/quick-date";
import { MultiSearchPicker, SearchPicker, type PickItem } from "@/components/forms/search-picker";
import { Button } from "@/components/ui/button";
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const common = { title, description: description || null, due_date: due || null, priority, assignee_ids: assignees };
    const parsed = project ? quickProjectTaskSchema.safeParse({ ...common, project_id: project.id, group_id: groupId }) : generalTaskCreateSchema.safeParse({ ...common, client_id: clientId });
    const errs = parsed.success ? {} : fieldErrors(parsed.error);
    if (project && !groupId) errs.group_id = "Choose the group it goes in";
    setErrors(errs);
    if (Object.keys(errs).length) return focusFirstError(document.querySelector("[data-form-sheet]"));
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
      error={formError}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SheetSubmit busy={busy} data-create-submit>
            {project ? "Add to project" : "Create and assign"}
          </SheetSubmit>
        </>
      }
    >
      <Field id="nt-title" label="What needs doing?" required error={errors.title}>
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
            <Field id="nt-group" label="Group" required error={errors.group_id}>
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
        error={errors.assignee_ids}
        hint={project ? `Only people on ${project.name} — optional for a project task.` : "Search by name. Recent picks come first."}
      >
        <MultiSearchPicker items={peopleItems} value={assignees} onChange={setAssignees} placeholder="Choose people" title="Who should do it?" searchPlaceholder="Find a colleague" recentKey="people" emptyText={project ? "Nobody is on this project yet — add people in its Settings." : undefined} />
      </Field>
      <Field id="nt-due" label="Due" error={errors.due_date}>
        <QuickDate value={due} onChange={setDue} label="Due date" />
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
        <Field id="nt-details" label="Details" error={errors.description}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={8000} placeholder="e.g. Call Mr Borg, ask if they reviewed our revised price." />
        </Field>
      </MoreOptions>
    </FormSheet>
  );
}
