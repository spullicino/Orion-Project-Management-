import { Activity, AlertTriangle, Bell, Gavel, LayoutGrid, ShieldAlert, Truck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { HealthBadge } from "@/components/health-badge";
import { Card } from "@/components/ui/card";
import type { TeamDay } from "@/lib/data/today";
import { healthSummary } from "@/lib/health";
import { actionable, previewText, type AttentionRow } from "@/lib/today";
import { cn } from "@/lib/utils";
import { AllClear, AllClearSummary, AttentionList, ExceptionColumns, MetricGrid, NotPostedRow, Section, type Metric } from "./today-parts";

const ago = (iso: string, nowMs: number) => {
  const min = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 60000));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

/** Where "See all N projects that need attention" goes: the Projects list filtered the same way, with its heading. */
export const ATTENTION_HREF = "/projects?view=attention";
/** Blockers / At risk on Today are the headline counts only — the full list (every item, every kind) is Needs attention. */
const toAttention = (
  <Link href="/attention" className="inline-flex h-11 items-center text-sm font-medium text-primary hover:underline md:h-8" data-today-attention-link>
    Headlines only · full list in Needs attention →
  </Link>
);
/** At risk and Blockers show this many rows, then "Show N more". */
export const RISK_LIMIT = 5;
const PROJECT_LIMIT = 3;

/** Projects behind plan: each one its own row, straight to its dashboard; the rest on the filtered list. */
function ProjectRows({ projects, max = PROJECT_LIMIT }: { projects: TeamDay["projects"]; max?: number }) {
  return (
    <>
      {projects.slice(0, max).map((p) => (
        <li key={p.id}>
          <Link href={`/projects/${p.id}/dashboard`} data-today-row="project" className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
            <span className={cn("h-8 w-1 shrink-0 rounded-full", p.health!.level === "red" ? "bg-destructive" : "bg-amber-500")} aria-hidden />
            <span className="min-w-0 flex-1">
              {/* Long names wrap (two lines) instead of being cut beside the pill. */}
              <span className="line-clamp-2 break-words font-medium">{p.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{healthSummary(p.health!)}</span>
            </span>
            <HealthBadge level={p.health!.level} className="shrink-0" />
          </Link>
        </li>
      ))}
      {projects.length > max && (
        <li>
          <Link href={ATTENTION_HREF} data-today-row="projects-more" data-count={projects.length} className="flex h-11 items-center px-4 text-sm text-primary hover:underline">
            See all {projects.length} projects that need attention →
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

const dayName = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`)) : "";
const scheduleRows = (b: NonNullable<TeamDay["bookings"]>): AttentionRow[] => [
  // The link opens the day of the first one, so the detail names that day.
  { key: "clashes", label: "Clashing visits", detail: `Same technician twice at once · first on ${dayName(b.clashDay)}`, count: b.clashes, href: `/schedule?view=day&date=${b.clashDay ?? ""}`, tone: "bad" },
  { key: "nobody", label: "Visits with nobody booked", detail: `First on ${dayName(b.nobodyDay)}`, count: b.nobody, href: `/schedule?view=day&date=${b.nobodyDay ?? ""}`, tone: "warn" },
];

const materialRows = (m: TeamDay["materials"]) => ({
  waiting: { key: "materials-new", label: "Material requests waiting", detail: "Nobody has acted on them yet", count: m.waiting, href: "/materials?show=new", tone: "warn" } as AttentionRow,
  late: { key: "materials-late", label: "Materials overdue (waiting for parts)", detail: "Past the needed-by date", count: m.late, href: "/materials?show=late", tone: "warn" } as AttentionRow,
});

type Block = { id: string; title: string; icon: LucideIcon; rows: AttentionRow[]; extra?: React.ReactNode; empty: string; aside?: React.ReactNode; limit?: number };

/** Sections with something to act on, in their order, then the numbers; empty sections fold into one "All clear" line at the end. */
/**
 * `more`: panels that flow in the same two balanced columns as the sections (so a short one never leaves a
 * big gap beside a tall one — Prompt 16B). `after`: full width, below.
 */
function Layout({ view, blocks, after, more }: { view: string; blocks: Block[]; after?: React.ReactNode; more?: React.ReactNode }) {
  const active = blocks.filter((b) => b.rows.length || b.extra);
  const clear = blocks.filter((b) => !b.rows.length && !b.extra);
  return (
    <div className="grid gap-6" data-today-view={view}>
      {(active.length > 0 || more) && (
        <ExceptionColumns>
          {active.map((b) => (
            <Section key={b.id} id={b.id} title={b.title} icon={b.icon} aside={b.aside}>
              <AttentionList rows={b.rows} empty={b.empty} limit={b.limit}>
                {b.extra}
              </AttentionList>
            </Section>
          ))}
          {more}
        </ExceptionColumns>
      )}
      {after}
      <AllClearSummary items={clear.map((b) => ({ id: b.id, title: b.title, text: b.empty }))} />
    </div>
  );
}

const extras = (d: TeamDay) => {
  const missing = d.updates?.missing ?? [];
  return d.projects.length || missing.length ? (
    <>
      <ProjectRows projects={d.projects} />
      <NotPostedRow people={missing} />
    </>
  ) : null;
};

const teamUpdatesLink = (
  <Link href="/daily-update/team" data-today-link="team-updates" className="inline-flex h-11 items-center text-sm text-primary hover:underline md:h-8">
    Team daily updates →
  </Link>
);

/** Managers: dispatch, crew, blockers, then today's board. */
export function CrewDayView({ day: d }: { day: TeamDay }) {
  const t = d.tickets ? ticketRows(d.tickets) : null;
  const m = materialRows(d.materials);
  const crew = d.crew;
  const blocks: Block[] = [
    ...(t || d.bookings
      ? [{ id: "dispatch", title: "Dispatch", icon: Truck, rows: actionable([t?.unassigned, t?.unscheduled, ...(d.bookings ? scheduleRows(d.bookings) : [])]), empty: "every ticket has someone and a visit; no clashes." }]
      : []),
    ...(crew
      ? [
          {
            id: "crew",
            title: "Crew",
            icon: Users,
            rows: actionable([
              { key: "forgot", label: "Probably forgot to punch out", count: crew.forgot, href: "/attendance/team#forgot", tone: "bad" },
              { key: "away", label: "Punched in away from their project", count: crew.away, href: "/attendance/team#in-now", tone: "warn" },
              { key: "not-in", label: "Not punched in today", detail: "Not on leave", count: crew.notIn, href: "/attendance/team#not-in", tone: "info" },
            ]),
            empty: "everyone expected is punched in, on their project.",
            aside: (
              <Link href="/attendance/team#in-now" data-today-metric="in-now" data-count={crew.inNow} className="inline-flex h-11 items-center text-sm text-primary hover:underline md:h-8">
                {crew.inNow} in now{crew.onLeave ? ` · ${crew.onLeave} on leave` : ""} →
              </Link>
            ),
          } as Block,
        ]
      : []),
    { id: "blockers", title: "Blockers", icon: AlertTriangle, rows: actionable([t?.overdue, t?.waiting, m.waiting, m.late]), extra: extras(d), empty: "nothing blocked right now.", limit: RISK_LIMIT, aside: toAttention },
  ];
  return (
    <Layout
      view="crew"
      blocks={blocks}
      after={
        <Section id="board" title="Today's board" icon={LayoutGrid} aside={teamUpdatesLink}>
          <MetricGrid
            items={[
              ...(d.bookings ? [{ key: "visits", label: "Visits today", value: d.bookings.today, href: "/schedule?view=day" }] : []),
              ...(d.tickets ? [{ key: "tickets", label: "Open tickets", value: d.tickets.open, href: "/aftersales" }] : []),
              ...(d.updates ? [{ key: "updates", label: "Updates posted today", value: d.updates.posted, href: "/daily-update/team" }] : []),
              { key: "materials", label: "Open material requests", value: d.materials.open, href: "/materials" },
              ...(crew ? [{ key: "in", label: "Punched in now", value: crew.inNow, href: "/attendance/team#in-now" }] : []),
            ]}
          />
        </Section>
      }
    />
  );
}

/** Administrators: decisions, risks, today's operation, what changed. */
export function CompanyDayView({ day: d, nowMs }: { day: TeamDay; nowMs: number }) {
  const t = d.tickets ? ticketRows(d.tickets) : null;
  const m = materialRows(d.materials);
  const a = d.approvals;
  const blocks: Block[] = [
    {
      id: "decisions",
      title: "Needs decision",
      icon: Gavel,
      rows: actionable([
        t?.unassigned,
        a && { key: "people", label: "People waiting for approval", count: a.people, href: "/admin#pending", tone: "warn" },
        a && { key: "leave", label: "Leave to approve", count: a.leave, href: "/attendance/leave#to-approve", tone: "warn" },
        a && { key: "fixes", label: "Punch corrections asked", count: a.fixes, href: "/attendance/days#corrections", tone: "warn" },
        m.waiting,
        d.crew && { key: "forgot", label: "Missing punch-outs", detail: "Still punched in from an earlier shift", count: d.crew.forgot, href: "/attendance/team#forgot", tone: "bad" },
      ]),
      empty: "no decisions waiting on you.",
    },
    {
      id: "risk",
      title: "At risk",
      icon: ShieldAlert,
      rows: actionable([
        t?.overdue,
        t?.dueSoon,
        d.maintenance && { key: "maint-overdue", label: "Maintenance overdue", count: d.maintenance.overdue, href: "/aftersales/maintenance?show=overdue", tone: "bad" },
        m.late,
        d.bookings && scheduleRows(d.bookings)[0],
        d.maintenance && { key: "maint-undated", label: "Maintenance: date to confirm", detail: "Chase the client for a date", count: d.maintenance.undated, href: "/aftersales/maintenance?show=undated", tone: "info" },
        t?.waiting,
      ]),
      extra: extras(d),
      empty: "nothing at risk right now.",
      limit: RISK_LIMIT,
      aside: toAttention,
    },
  ];
  const metrics: Metric[] = [
    ...(d.crew ? [{ key: "in", label: "Crew punched in now", value: d.crew.inNow, href: "/attendance/team#in-now" }] : []),
    ...(d.updates ? [{ key: "updates", label: "Daily updates today", value: d.updates.posted, href: "/daily-update/team" }] : []),
    ...(d.bookings ? [{ key: "visits", label: "Visits scheduled today", value: d.bookings.today, href: "/schedule?view=day" }] : []),
    ...(d.tickets ? [{ key: "tickets", label: "Open tickets", value: d.tickets.open, href: "/aftersales" }] : []),
    { key: "materials", label: "Open material requests", value: d.materials.open, href: "/materials" },
  ];

  return (
    <Layout
      view="company"
      blocks={blocks}
      more={
        <>
          <Section id="operation" title="Today's operation" icon={Activity} aside={teamUpdatesLink}>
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
            {d.recent.length ? (
              <Card className="overflow-hidden p-0">
                <ul className="divide-y">
                  {d.recent.map((n) => (
                    <li key={n.id}>
                      <Link href={n.link ?? "/notifications"} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
                        <Bell className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className={cn("line-clamp-2 break-words", n.read_at ? "text-muted-foreground" : "font-semibold")}>{n.title}</span>
                          {n.body && <span className="block truncate text-sm text-muted-foreground">{previewText(n.body)}</span>}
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
        </>
      }
    />
  );
}
