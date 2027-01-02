import { CalendarClock, CalendarX2, Camera, CheckCircle2, ChevronRight, ClipboardPenLine, Clock, ListChecks, MapPin, Navigation, Phone, PlayCircle, Plus, Wrench } from "lucide-react";
import Link from "next/link";
import { PunchPanel } from "@/components/attendance/punch-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { maltaTime } from "@/lib/attendance";
import type { MyDay } from "@/lib/data/today";
import { dailyUpdateHref } from "@/lib/today";
import { mapsLink, telLink, upNext, type TodayItem } from "@/lib/today";
import { cn } from "@/lib/utils";
import { AllClear, AllClearSummary, ProjectTag, Section } from "./today-parts";

const span = (i: TodayItem) => (i.start ? `${maltaTime(i.start)}${i.end ? `–${maltaTime(i.end)}` : ""}` : null);
const where = (i: TodayItem) => [i.customer, i.site].filter(Boolean).join(" · ") || i.project?.name || null;
const KIND: Record<TodayItem["kind"], string> = { visit: "Visit", ticket: "Ticket", task: "Task", maintenance: "Maintenance", follow_up: "Follow-up", opportunity: "Opportunity", tender: "Tender" };

/**
 * My day, in order: punch, up next, today, assigned but not booked, daily update.
 * Everything a technician needs without leaving Today.
 */
export function MyDayView({
  day,
  userId,
  nowMs,
  noticeSeen,
  attendance,
  aftersales,
  extra,
}: {
  day: MyDay;
  userId: string;
  nowMs: number;
  noticeSeen: boolean;
  attendance: boolean;
  aftersales: boolean;
  /** Anything else of mine (comments waiting for a reply), after the five sections. */
  extra?: React.ReactNode;
}) {
  const next = upNext(day.items, nowMs);
  const hasUnscheduled = day.unscheduled.length > 0 || day.undatedTasks > 0;
  // Empty sections fold into one "All clear" line at the end, so they never push my work down.
  const clear = [
    ...(aftersales && !next ? [{ id: "next", title: "Up next", text: "no more visits booked for you today." }] : []),
    ...(!hasUnscheduled ? [{ id: "unscheduled", title: "Assigned, not scheduled", text: "everything you have is booked in or dated." }] : []),
  ];
  // Computers: Punch and Up next share the top row. With only one of them, Daily update moves up beside it,
  // so the top row is never half empty (Prompt 16B). Phones keep the order as written.
  const top = (attendance ? 1 : 0) + (aftersales && next ? 1 : 0);
  return (
    <div className="grid gap-6 lg:grid-cols-2" data-today-view="mine">
      {attendance && (
        <Section id="punch" title="Punch" icon={Clock} className="lg:-order-2">
          <Card>
            <CardContent className="grid gap-3 p-4">
              <PunchPanel compact userId={userId} last={day.lastPunch} nowMs={nowMs} noticeSeen={noticeSeen} />
              {day.allocation && (
                <p className="flex min-w-0 items-center gap-1.5 text-sm" data-today="allocation">
                  On <ProjectTag name={day.allocation.name} color={day.allocation.color} className="font-medium" />
                </p>
              )}
            </CardContent>
          </Card>
        </Section>
      )}

      {aftersales && next && (
        <Section id="next" title="Up next" icon={PlayCircle} className="lg:-order-2">
          <UpNext item={next} />
        </Section>
      )}

      <div className="lg:col-span-2">
        <Section
          id="today"
          title="Today"
          icon={CalendarClock}
          aside={
            <Link href="/my-tasks" className="inline-flex h-11 items-center text-sm text-primary hover:underline md:h-8">
              All my tasks →
            </Link>
          }
        >
          {day.items.length ? (
            <Card className="overflow-hidden p-0">
              <ol className="divide-y">
                {day.items.map((i) => (
                  <li key={i.key}>
                    <Link href={i.href} data-today-item={i.kind} className={cn("flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40", i.done && "opacity-60")}>
                      <span className={cn("w-24 shrink-0 text-sm tabular-nums", i.overdue ? "font-semibold text-destructive" : i.start ? "font-semibold" : "text-muted-foreground")}>
                        {span(i) ?? (i.overdue ? "Overdue" : "Due today")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("line-clamp-2 break-words font-medium", i.done && "line-through")}>{i.title}</span>
                        <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                          <span className="shrink-0">{KIND[i.kind]} ·</span>
                          {i.project ? (
                            <ProjectTag name={i.project.name} color={i.project.color} />
                          ) : (
                            <span className="truncate">{[i.customer, i.site].filter(Boolean).join(" · ")}</span>
                          )}
                          {i.done && <span className="shrink-0">· done</span>}
                        </span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ol>
            </Card>
          ) : (
            <AllClear>
              Nothing booked or due today.
              {day.laterTasks > 0 && (
                <>
                  {" "}
                  <Link href="/my-tasks" className="text-primary hover:underline">
                    {day.laterTasks} {day.laterTasks === 1 ? "task is" : "tasks are"} due later
                  </Link>
                  .
                </>
              )}
            </AllClear>
          )}
        </Section>
      </div>

      {hasUnscheduled && (
      <Section id="unscheduled" title="Assigned, not scheduled" icon={CalendarX2} className={top === 1 || day.update === undefined ? "lg:col-span-2" : undefined}>
        {(
          <Card className="overflow-hidden p-0">
            <ul className="divide-y">
              {day.unscheduled.slice(0, 5).map((t) => (
                <li key={t.number}>
                  <Link href={`/aftersales/tickets/${t.number}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
                    <Wrench className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words font-medium">{t.subject}</span>
                      <span className="block truncate text-sm text-muted-foreground">{[t.customer, t.site].filter(Boolean).join(" · ") || "No visit booked"}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
              {day.unscheduled.length > 5 && (
                <li>
                  <Link href="/aftersales?view=unscheduled" className="flex h-11 items-center px-4 text-sm text-primary hover:underline">
                    See all {day.unscheduled.length} →
                  </Link>
                </li>
              )}
              {day.undatedTasks > 0 && (
                <li>
                  <Link href="/my-tasks" data-count={day.undatedTasks} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
                    <ListChecks className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 font-medium">
                      {day.undatedTasks} {day.undatedTasks === 1 ? "task has" : "tasks have"} no due date
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              )}
            </ul>
          </Card>
        )}
      </Section>
      )}

      {day.update !== undefined && (
        <Section id="update" title="Daily update" icon={ClipboardPenLine} className={top === 1 ? "lg:-order-1" : undefined}>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-4" data-today="update" data-posted={day.update ? "yes" : "no"}>
              {day.update ? (
                <>
                  <CheckCircle2 className="size-6 shrink-0 text-success" aria-hidden />
                  <p className="min-w-0 flex-1 basis-48">
                    <span className="block font-semibold">Posted at {maltaTime(day.update.created_at)}</span>
                    <span className="block text-sm text-muted-foreground">Thanks — you can add another if more happened.</span>
                  </p>
                  <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
                    <Button asChild variant="outline" className="h-11">
                      <Link href={dailyUpdateHref(day.updateProject, true)} aria-label="Photo update">
                        <Camera aria-hidden /> Photo
                      </Link>
                    </Button>
                    <Button asChild variant="outline" className="h-11">
                      <Link href={dailyUpdateHref(day.updateProject)} data-today-post>
                        <Plus aria-hidden /> Update
                      </Link>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <ClipboardPenLine className="size-6 shrink-0 text-amber-600" aria-hidden />
                  <p className="min-w-0 flex-1 basis-48">
                    <span className="block font-semibold">Due today</span>
                    <span className="block text-sm text-muted-foreground">Work done, issues, materials needed and photos — two minutes.</span>
                  </p>
                  <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
                    <Button asChild variant="outline" className="h-11">
                      <Link href={dailyUpdateHref(day.updateProject, true)} aria-label="Photo update">
                        <Camera aria-hidden /> Photo
                      </Link>
                    </Button>
                    <Button asChild className="h-11">
                      <Link href={dailyUpdateHref(day.updateProject)} data-today-post>
                        <Plus aria-hidden /> Update
                      </Link>
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </Section>
      )}

      {extra && <div className="lg:col-span-2">{extra}</div>}
      {clear.length > 0 && (
        <div className="lg:col-span-2">
          <AllClearSummary items={clear} />
        </div>
      )}
    </div>
  );
}

function UpNext({ item }: { item: TodayItem }) {
  return (
    <Card data-today="up-next">
      <CardContent className="grid gap-3 p-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold tabular-nums text-primary">{span(item)}</p>
          <p className="line-clamp-2 text-lg font-semibold leading-snug">{item.title}</p>
          {where(item) && <p className="truncate text-sm text-muted-foreground">{where(item)}</p>}
          {item.address && (
            <p className="mt-1 flex items-start gap-1.5 text-sm">
              <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0">{item.address}</span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {item.address && (
            <Button asChild variant="outline" className="h-11 flex-1">
              <a href={mapsLink(item.address)} target="_blank" rel="noreferrer">
                <Navigation aria-hidden /> Navigate
              </a>
            </Button>
          )}
          {item.phone && (
            <Button asChild variant="outline" className="h-11 flex-1">
              <a href={telLink(item.phone)}>
                <Phone aria-hidden /> Call
              </a>
            </Button>
          )}
          <Button asChild className="h-11 flex-1">
            <Link href={item.href}>
              <PlayCircle aria-hidden /> Open job
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
