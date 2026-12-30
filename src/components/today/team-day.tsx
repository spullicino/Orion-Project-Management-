import { Activity, AlertTriangle, Bell, Gavel, LayoutGrid, ShieldAlert, Truck, Users } from "lucide-react";
import Link from "next/link";
import { HealthBadge } from "@/components/health-badge";
import { Card } from "@/components/ui/card";
import type { TeamDay } from "@/lib/data/today";
import { healthSummary } from "@/lib/health";
import { actionable, type AttentionRow } from "@/lib/today";
import { cn } from "@/lib/utils";
import { AllClear, AttentionList, MetricGrid, NotPostedRow, Section, type Metric } from "./today-parts";

const ago = (iso: string, nowMs: number) => {
  const min = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 60000));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

/** Projects behind plan: each one its own row, straight to its dashboard. */
function ProjectRows({ projects, max = 4 }: { projects: TeamDay["projects"]; max?: number }) {
  return (
    <>
      {projects.slice(0, max).map((p) => (
        <li key={p.id}>
          <Link href={`/projects/${p.id}/dashboard`} data-today-row="project" className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
            <span className={cn("h-8 w-1 shrink-0 rounded-full", p.health!.level === "red" ? "bg-destructive" : "bg-amber-500")} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{p.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{healthSummary(p.health!)}</span>
            </span>
            <HealthBadge level={p.health!.level} />
          </Link>
        </li>
      ))}
      {projects.length > max && (
        <li>
          <Link href="/projects" className="flex h-11 items-center px-4 text-sm text-primary hover:underline">
            {projects.length - max} more {projects.length - max === 1 ? "project needs" : "projects need"} attention →
          </Link>
        </li>
      )}
    </>
  );
}

const ticketRows = (t: NonNullable<TeamDay["tickets"]>) => ({
  unassigned: { key: "unassigned", label: "Unassigned tickets", count: t.unassigned, href: "/aftersales?view=unassigned", tone: "bad" } as AttentionRow,
  unscheduled: { key: "unscheduled", label: "Assigned, no visit booked", count: t.unscheduled, href: "/aftersales?view=unscheduled", tone: "warn" } as AttentionRow,
  overdue: { key: "overdue", label: "Overdue tickets", detail: "Past their response or fix time", count: t.overdue, href: "/aftersales?view=overdue", tone: "bad" } as AttentionRow,
  dueSoon: { key: "due-soon", label: "Due in the next 4 hours", detail: "Response or fix time close", count: t.dueSoon, href: "/aftersales?view=due_soon", tone: "warn" } as AttentionRow,
  waiting: { key: "waiting", label: "Waiting for the customer", count: t.waiting, href: "/aftersales?view=waiting", tone: "info" } as AttentionRow,
});

const scheduleRows = (b: NonNullable<TeamDay["bookings"]>): AttentionRow[] => [
  {
    key: "clashes",
    label: "Clashing visits",
    detail: "Same technician booked twice at once (next 7 days)",
    count: b.clashes,
    href: `/schedule?view=day&date=${b.clashDay ?? ""}`,
    tone: "bad",
  },
  { key: "nobody", label: "Visits with nobody booked", detail: "Next 7 days", count: b.nobody, href: `/schedule?view=day&date=${b.nobodyDay ?? ""}`, tone: "warn" },
];

const materialRows = (m: TeamDay["materials"]) => ({
  waiting: { key: "materials-new", label: "Material requests waiting", detail: "Nobody has acted on them yet", count: m.waiting, href: "/materials?show=new", tone: "warn" } as AttentionRow,
  late: { key: "materials-late", label: "Materials late (waiting for parts)", count: m.late, href: "/materials?show=late", tone: "warn" } as AttentionRow,
});

/** Managers: dispatch, crew, blockers, then today's board. */
export function CrewDayView({ day }: { day: TeamDay }) {
  const t = day.tickets ? ticketRows(day.tickets) : null;
  const m = materialRows(day.materials);
  const dispatch = actionable([t?.unassigned, t?.unscheduled, ...(day.bookings ? scheduleRows(day.bookings) : [])]);
  const crew = day.crew;
  const crewRows = crew
    ? actionable([
        { key: "forgot", label: "Probably forgot to punch out", count: crew.forgot, href: "/attendance/team#forgot", tone: "bad" },
        { key: "away", label: "Punched in away from their project", count: crew.away, href: "/attendance/team#in-now", tone: "warn" },
        { key: "not-in", label: "Not punched in today", detail: "Not on leave", count: crew.notIn, href: "/attendance/team#not-in", tone: "info" },
      ])
    : [];
  const blockers = actionable([t?.overdue, t?.waiting, m.late]);
  const missing = day.updates?.missing ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-2" data-today-view="crew">
      {(t || day.bookings) && (
        <Section id="dispatch" title="Dispatch" icon={Truck}>
          <AttentionList rows={dispatch} empty="Every ticket has someone and a visit; no clashes. 👍" />
        </Section>
      )}

      {crew && (
        <Section
          id="crew"
          title="Crew"
          icon={Users}
          aside={
            <Link href="/attendance/team" data-today-metric="in-now" data-count={crew.inNow} className="inline-flex h-11 items-center text-sm text-primary hover:underline md:h-8">
              {crew.inNow} in now{crew.onLeave ? ` · ${crew.onLeave} on leave` : ""} →
            </Link>
          }
        >
          <AttentionList rows={crewRows} empty="Everyone expected is punched in, on their project." />
        </Section>
      )}

      <Section id="blockers" title="Blockers" icon={AlertTriangle}>
        <AttentionList rows={blockers} empty="Nothing blocked right now.">
          {day.projects.length || missing.length ? (
            <>
              <ProjectRows projects={day.projects} />
              <NotPostedRow people={missing} />
            </>
          ) : null}
        </AttentionList>
      </Section>

      <Section id="board" title="Today's board" icon={LayoutGrid}>
        <MetricGrid
          items={[
            ...(day.bookings ? [{ key: "visits", label: "Visits today", value: day.bookings.today, href: "/schedule?view=day" }] : []),
            ...(day.tickets ? [{ key: "tickets", label: "Open tickets", value: day.tickets.open, href: "/aftersales" }] : []),
            ...(day.updates ? [{ key: "updates", label: "Updates posted", value: day.updates.posted, href: "/daily-update/team" }] : []),
            { key: "materials", label: "Open material requests", value: day.materials.open, href: "/materials" },
          ]}
        />
      </Section>
    </div>
  );
}

/** Administrators: decisions, risks, today's operation, what changed. */
export function CompanyDayView({ day, nowMs }: { day: TeamDay; nowMs: number }) {
  const t = day.tickets ? ticketRows(day.tickets) : null;
  const m = materialRows(day.materials);
  const a = day.approvals;
  const decisions = actionable([
    t?.unassigned,
    a && { key: "people", label: "People waiting for approval", count: a.people, href: "/admin", tone: "warn" },
    a && { key: "leave", label: "Leave to approve", count: a.leave, href: "/attendance/leave", tone: "warn" },
    a && { key: "fixes", label: "Punch corrections asked", count: a.fixes, href: "/attendance/days", tone: "warn" },
    m.waiting,
    day.crew && { key: "forgot", label: "Missing punch-outs", detail: "Still punched in from an earlier shift", count: day.crew.forgot, href: "/attendance/team#forgot", tone: "bad" },
  ]);
  const risks = actionable([
    t?.overdue,
    t?.dueSoon,
    day.maintenance && { key: "maint-overdue", label: "Maintenance overdue", count: day.maintenance.overdue, href: "/aftersales/maintenance", tone: "bad" },
    m.late,
    day.bookings && scheduleRows(day.bookings)[0],
    day.maintenance && { key: "maint-undated", label: "Maintenance plans with no date", detail: "Chase the client for a date", count: day.maintenance.undated, href: "/aftersales/maintenance", tone: "info" },
    t?.waiting,
  ]);
  const missing = day.updates?.missing ?? [];
  const metrics: Metric[] = [
    ...(day.crew ? [{ key: "in", label: "Crew punched in", value: day.crew.inNow, href: "/attendance/team#in-now" }] : []),
    ...(day.updates ? [{ key: "updates", label: "Daily updates today", value: day.updates.posted, href: "/daily-update/team" }] : []),
    ...(day.bookings ? [{ key: "visits", label: "Visits scheduled today", value: day.bookings.today, href: "/schedule?view=day" }] : []),
    ...(day.tickets ? [{ key: "tickets", label: "Open tickets", value: day.tickets.open, href: "/aftersales" }] : []),
    { key: "materials", label: "Open material requests", value: day.materials.open, href: "/materials" },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-2" data-today-view="company">
      <Section id="decisions" title="Needs decision" icon={Gavel}>
        <AttentionList rows={decisions} empty="No decisions waiting on you. 👍" />
      </Section>

      <Section id="risk" title="At risk" icon={ShieldAlert}>
        <AttentionList rows={risks} empty="Nothing at risk right now.">
          {day.projects.length || missing.length ? (
            <>
              <ProjectRows projects={day.projects} />
              <NotPostedRow people={missing} />
            </>
          ) : null}
        </AttentionList>
      </Section>

      <Section id="operation" title="Today's operation" icon={Activity}>
        <MetricGrid items={metrics} />
      </Section>

      <Section
        id="recent"
        title="Recently changed"
        icon={Bell}
        aside={
          <Link href="/notifications" className="inline-flex h-11 items-center text-sm text-primary hover:underline md:h-8">
            All notifications →
          </Link>
        }
      >
        {day.recent.length ? (
          <Card className="overflow-hidden p-0">
            <ul className="divide-y">
              {day.recent.map((n) => (
                <li key={n.id}>
                  <Link href={n.link ?? "/notifications"} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
                    <Bell className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate", n.read_at ? "text-muted-foreground" : "font-semibold")}>{n.title}</span>
                      {n.body && <span className="block truncate text-sm text-muted-foreground">{n.body}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{ago(n.created_at, nowMs)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <AllClear>Nothing new for you.</AllClear>
        )}
      </Section>
    </div>
  );
}
