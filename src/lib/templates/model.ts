import { z } from "zod";
import { todayISO } from "@/lib/board";

/**
 * Templates (Prompt 21): reusable starting points for projects, tasks, tickets, daily updates and
 * material requests. A template only ever fills the normal form for review — it never creates, posts or
 * sends anything by itself.
 *
 * What a template never holds (checked here and by the database, 0074): who it's for (customer, client,
 * site, contact, asset), where it goes (project), when (real dates — only relative ones like "+3 days"),
 * who wrote it, photos, files, comments, signatures. Those are always chosen when the template is used.
 */

export const TEMPLATE_KINDS = ["project", "task", "ticket", "daily_update", "material_request"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export type TemplateScope = "personal" | "company";

export const KIND_LABEL: Record<TemplateKind, { one: string; many: string; use: string }> = {
  project: { one: "Project", many: "Projects", use: "New project" },
  task: { one: "Task", many: "Tasks", use: "New task" },
  ticket: { one: "Ticket", many: "Tickets", use: "New ticket" },
  daily_update: { one: "Daily update", many: "Daily updates", use: "Daily update" },
  material_request: { one: "Material request", many: "Material requests", use: "Material request" },
};

/** Keys that must never appear anywhere in a template body (the database refuses them at the top level). */
export const FORBIDDEN_KEYS = [
  "customer_id", "client_id", "site_id", "contact_id", "asset_id", "equipment_id", "project_id",
  "work_date", "needed_by", "author_id", "photos", "files", "comments", "signature",
] as const;

// ---------------------------------------------------------------------------------------------------------
// Relative dates: "+3 days" or "next Monday", always worked out in Malta time.

export const relDateSchema = z.union([
  z.object({ in_days: z.number().int().min(0).max(730) }).strict(),
  z.object({ next_weekday: z.number().int().min(1).max(7) }).strict(), // 1 = Monday … 7 = Sunday
]);
export type RelDate = z.infer<typeof relDateSchema>;

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export function relDateText(r: RelDate | null | undefined): string {
  if (!r) return "No date";
  if ("in_days" in r) return r.in_days === 0 ? "Same day" : `+${r.in_days} ${r.in_days === 1 ? "day" : "days"}`;
  return `Next ${WEEKDAYS[r.next_weekday - 1]}`;
}

const isoToUTC = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const utcToISO = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Malta's date today (YYYY-MM-DD). */
export const maltaToday = (now = new Date()) => todayISO(now);

/**
 * The real date for a relative one, counted from `base` (a YYYY-MM-DD date — today in Malta, or the
 * project's start). "Next Monday" on a Monday is the Monday one week later.
 */
export function resolveRelDate(r: RelDate | null | undefined, base: string): string | null {
  if (!r) return null;
  const b = isoToUTC(base);
  if ("in_days" in r) return utcToISO(b + r.in_days * 86_400_000);
  const dow = ((new Date(b).getUTCDay() + 6) % 7) + 1; // 1 = Monday
  let ahead = (r.next_weekday - dow + 7) % 7;
  if (ahead === 0) ahead = 7;
  return utcToISO(b + ahead * 86_400_000);
}

/** The relative date for a real one (saving a record as a template): days after `base`, or none if before. */
export function toRelDate(date: string | null | undefined, base: string): RelDate | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const days = Math.round((isoToUTC(date) - isoToUTC(base)) / 86_400_000);
  return days >= 0 && days <= 730 ? { in_days: days } : null;
}

/** "Fri 9 Jan" for showing the real date next to the relative one. */
export function shortDay(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(isoToUTC(iso)));
}

// ---------------------------------------------------------------------------------------------------------
// Bodies, one per kind. Strict: anything else (a customer, a project, a photo…) is refused.

const text = (max: number) => z.string().trim().max(max).default("");
const uuid = z.string().uuid();
const checklist = z.array(z.string().trim().min(1).max(300)).max(50).default([]);
export const taskPriority = z.enum(["low", "medium", "high", "critical"]);
export const ticketPriority = z.enum(["low", "normal", "high", "urgent"]);

export const templateTaskLine = z
  .object({
    title: z.string().trim().min(1, "Give every task a name").max(300),
    description: text(8000),
    priority: taskPriority.default("medium"),
    start: relDateSchema.nullable().default(null),
    due: relDateSchema.nullable().default(null),
    checklist,
    /** A person (kept only if they can be chosen when it's used) … */
    assignee_id: uuid.nullable().default(null),
    /** … or just the kind of person it needs (chosen on the board later). */
    assignee_role: z.enum(["technician", "manager"]).nullable().default(null),
  })
  .strict();
export type TemplateTaskLine = z.infer<typeof templateTaskLine>;

export const projectBody = z
  .object({
    description: text(8000),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().default(null),
    /** End date = start + this. */
    length: relDateSchema.nullable().default(null),
    sections: z
      .array(z.object({ name: z.string().trim().min(1, "Give every section a name").max(120), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().default(null), tasks: z.array(templateTaskLine).max(150).default([]) }).strict())
      .max(30)
      .default([]),
  })
  .strict()
  .refine((b) => b.sections.reduce((n, s) => n + s.tasks.length, 0) <= 300, { message: "A project template can have up to 300 tasks" });

export const taskBody = z
  .object({
    title: z.string().trim().min(1, "Give the task a name").max(300),
    description: text(8000),
    priority: taskPriority.default("medium"),
    due: relDateSchema.nullable().default(null),
    checklist,
    assignee_id: uuid.nullable().default(null),
  })
  .strict();

export const ticketBody = z
  .object({
    subject: text(300),
    report: text(20000),
    priority: ticketPriority.default("normal"),
    category_id: uuid.nullable().default(null),
    assignee_id: uuid.nullable().default(null),
  })
  .strict()
  .refine((b) => b.subject || b.report, { message: "Write a subject or what's usually reported" });

const itemRow = z
  .object({
    name: z.string().trim().min(1, "Write what's needed").max(200),
    quantity: z.coerce.number().positive("The quantity must be more than 0").max(1_000_000).default(1),
    unit: z.string().trim().min(1).max(20).default("pcs"),
    note: text(300),
    product_id: uuid.nullable().default(null),
  })
  .strict();
export type TemplateItemRow = z.infer<typeof itemRow>;

export const dailyBody = z
  .object({
    work_done: text(8000),
    issues: text(4000),
    materials: z.array(itemRow).max(30).default([]),
  })
  .strict()
  .refine((b) => b.work_done || b.issues || b.materials.length, { message: "Add some starter text or a material" });

export const materialBody = z
  .object({
    items: z.array(itemRow).min(1, "Add at least one item").max(100),
    urgent: z.boolean().default(false),
    delivery_note: text(1000),
    /** Suggested needed-by date — shown as a real date to confirm when it's used. */
    needed_in: relDateSchema.nullable().default(null),
  })
  .strict();

export const BODY_SCHEMA = {
  project: projectBody,
  task: taskBody,
  ticket: ticketBody,
  daily_update: dailyBody,
  material_request: materialBody,
} as const;

export type ProjectBody = z.infer<typeof projectBody>;
export type TaskBody = z.infer<typeof taskBody>;
export type TicketBody = z.infer<typeof ticketBody>;
export type DailyBody = z.infer<typeof dailyBody>;
export type MaterialBody = z.infer<typeof materialBody>;
export type BodyOf<K extends TemplateKind> = z.infer<(typeof BODY_SCHEMA)[K]>;

/** Any forbidden key anywhere in the body (nested too) — belt and braces on top of the strict schemas. */
export function findForbiddenKey(v: unknown): string | null {
  if (Array.isArray(v)) {
    for (const x of v) {
      const k = findForbiddenKey(x);
      if (k) return k;
    }
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if ((FORBIDDEN_KEYS as readonly string[]).includes(k)) return k;
      const inner = findForbiddenKey(x);
      if (inner) return inner;
    }
  }
  return null;
}

export function parseBody<K extends TemplateKind>(kind: K, body: unknown): { ok: true; body: BodyOf<K> } | { ok: false; error: string } {
  const bad = findForbiddenKey(body);
  if (bad) return { ok: false, error: "Templates can't hold customers, sites, projects, dates, people's records, photos or files." };
  const r = BODY_SCHEMA[kind].safeParse(body);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? "Please check the template" };
  return { ok: true, body: r.data as BodyOf<K> };
}

export const templateSaveSchema = z.object({
  id: uuid,
  kind: z.enum(TEMPLATE_KINDS),
  scope: z.enum(["personal", "company"]),
  name: z.string().trim().min(1, "Give the template a name").max(120),
  note: z.string().trim().max(500).nullable().optional().transform((v) => v || null),
  body: z.unknown(),
});
export type TemplateSaveInput = z.input<typeof templateSaveSchema>;

export type TemplateRow = {
  id: string;
  kind: TemplateKind;
  scope: TemplateScope;
  owner_id: string;
  name: string;
  note: string | null;
  body: unknown;
  archived_at: string | null;
  updated_at: string;
};

// ---------------------------------------------------------------------------------------------------------
// What a template fills, and what still needs choosing (shown before and after it's applied).

export type Known = { people?: Map<string, string>; categories?: Map<string, string>; products?: Set<string> };

export type Summary = {
  /** "Title: Commissioning check", "Checklist: 4 steps", "Due: +3 days → Fri 9 Jan". */
  fills: string[];
  /** Always chosen in the form: "Project", "Date", "Client and site". */
  needs: string[];
  /** Left blank because this person can't use it (never says who). */
  blanked: string[];
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const withDate = (r: RelDate | null | undefined, base: string) => (r ? `${relDateText(r)} → ${shortDay(resolveRelDate(r, base)!)}` : null);
const personNote = "A person saved in this template isn't available to you here, so it's left blank — choose someone.";

export function summarize(kind: TemplateKind, raw: unknown, known: Known = {}, today = maltaToday()): Summary {
  const parsed = parseBody(kind, raw);
  if (!parsed.ok) return { fills: [], needs: [], blanked: [parsed.error] };
  const s: Summary = { fills: [], needs: [], blanked: [] };
  const person = (id: string | null) => {
    if (!id) return null;
    const name = known.people?.get(id);
    if (!name) {
      if (!s.blanked.includes(personNote)) s.blanked.push(personNote);
      return null;
    }
    return name;
  };
  switch (kind) {
    case "project": {
      const b = parsed.body as ProjectBody;
      const tasks = b.sections.flatMap((x) => x.tasks);
      if (b.description) s.fills.push("Description");
      if (b.length) s.fills.push(`End date: ${relDateText(b.length)} after the start`);
      s.fills.push(`${count(b.sections.length, "section")} with ${count(tasks.length, "task")}`);
      const steps = tasks.reduce((n, t) => n + t.checklist.length, 0);
      if (steps) s.fills.push(`Checklists: ${count(steps, "step")}`);
      const dated = tasks.filter((t) => t.due || t.start).length;
      if (dated) s.fills.push(`Dates on ${count(dated, "task")}, counted from the start date`);
      const named = tasks.filter((t) => t.assignee_id && person(t.assignee_id)).length;
      if (named) s.fills.push(`People on ${count(named, "task")} (only if they're on the project)`);
      const roles = tasks.filter((t) => !t.assignee_id && t.assignee_role).length;
      if (roles) s.needs.push(`${count(roles, "task")} need someone chosen on the board`);
      s.needs.push("Project name", "Customer", "Start date", "Who works on it");
      break;
    }
    case "task": {
      const b = parsed.body as TaskBody;
      s.fills.push(`Title: ${b.title}`);
      if (b.description) s.fills.push("Description");
      s.fills.push(`Priority: ${b.priority[0].toUpperCase()}${b.priority.slice(1)}`);
      if (b.due) s.fills.push(`Due: ${withDate(b.due, today)}`);
      if (b.checklist.length) s.fills.push(`Checklist: ${count(b.checklist.length, "step")}`);
      const who = person(b.assignee_id);
      if (who) s.fills.push(`Assigned to: ${who}`);
      s.needs.push("Project (or General)");
      break;
    }
    case "ticket": {
      const b = parsed.body as TicketBody;
      if (b.subject) s.fills.push(`Subject: ${b.subject}`);
      if (b.report) s.fills.push("What's usually reported");
      s.fills.push(`Priority: ${b.priority[0].toUpperCase()}${b.priority.slice(1)} (sets the response times)`);
      if (b.category_id) {
        const c = known.categories?.get(b.category_id);
        if (c) s.fills.push(`Category: ${c}`);
        else s.blanked.push("The category saved in this template no longer exists, so it's left blank.");
      }
      const who = person(b.assignee_id);
      if (who) s.fills.push(`Assigned to: ${who}`);
      s.needs.push("Client", "Site", "Contact");
      break;
    }
    case "daily_update": {
      const b = parsed.body as DailyBody;
      if (b.work_done) s.fills.push("Work done (starter text)");
      if (b.issues) s.fills.push("Issues & delays (starter text)");
      if (b.materials.length) s.fills.push(`Materials needed: ${count(b.materials.length, "row")}`);
      s.needs.push("Project", "Date", "Hours", "Photos & files");
      break;
    }
    case "material_request": {
      const b = parsed.body as MaterialBody;
      s.fills.push(`Items: ${count(b.items.length, "row")}`);
      if (b.delivery_note) s.fills.push("Delivery notes");
      if (b.urgent) s.fills.push("Marked urgent");
      if (b.needed_in) s.fills.push(`Needed by: ${withDate(b.needed_in, today)} (check it)`);
      s.needs.push("Project", b.needed_in ? "Confirm the needed-by date" : "Needed-by date", "Photos");
      break;
    }
  }
  return s;
}

/** Keep a person only if they can be chosen here (never reveals who was left out). */
export const keepPerson = (id: string | null | undefined, allowed: Iterable<string>) => (id && new Set(allowed).has(id) ? id : null);

/** Shortened for lists: "Commissioning check · 4 steps · +3 days". */
export function oneLine(kind: TemplateKind, raw: unknown): string {
  const p = parseBody(kind, raw);
  if (!p.ok) return "Needs fixing";
  switch (kind) {
    case "project": {
      const b = p.body as ProjectBody;
      return `${count(b.sections.length, "section")} · ${count(b.sections.reduce((n, x) => n + x.tasks.length, 0), "task")}`;
    }
    case "task": {
      const b = p.body as TaskBody;
      return [b.title, b.checklist.length ? count(b.checklist.length, "step") : null, b.due ? relDateText(b.due) : null].filter(Boolean).join(" · ");
    }
    case "ticket": {
      const b = p.body as TicketBody;
      return [b.subject || "No subject", `${b.priority} priority`].join(" · ");
    }
    case "daily_update": {
      const b = p.body as DailyBody;
      return [b.work_done ? b.work_done.split("\n")[0].slice(0, 60) : null, b.materials.length ? count(b.materials.length, "material") : null].filter(Boolean).join(" · ") || "Starter text";
    }
    case "material_request": {
      const b = p.body as MaterialBody;
      return [count(b.items.length, "item"), b.urgent ? "urgent" : null, b.needed_in ? relDateText(b.needed_in) : null].filter(Boolean).join(" · ");
    }
  }
}

/** An empty body to start a new template from. */
export function blankBody(kind: TemplateKind): unknown {
  switch (kind) {
    case "project":
      return { description: "", color: null, length: null, sections: [{ name: "To do", color: null, tasks: [] }] };
    case "task":
      return { title: "", description: "", priority: "medium", due: null, checklist: [], assignee_id: null };
    case "ticket":
      return { subject: "", report: "", priority: "normal", category_id: null, assignee_id: null };
    case "daily_update":
      return { work_done: "", issues: "", materials: [] };
    case "material_request":
      return { items: [{ name: "", quantity: 1, unit: "pcs", note: "", product_id: null }], urgent: false, delivery_note: "", needed_in: null };
  }
}

/** Who may manage company templates of a kind (mirrors app.can_manage_company_template). */
export function canManageCompany(kind: TemplateKind, role: string, aftersalesManager = false) {
  return role === "admin" || role === "manager" || (kind === "ticket" && aftersalesManager);
}
