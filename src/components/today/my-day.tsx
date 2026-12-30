import { CalendarClock, CalendarX2, CheckCircle2, ChevronRight, ClipboardPenLine, Clock, ListChecks, MapPin, Navigation, Phone, PlayCircle, Wrench } from "lucide-react";
import Link from "next/link";
import { PunchPanel } from "@/components/attendance/punch-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { maltaTime } from "@/lib/attendance";
import type { MyDay } from "@/lib/data/today";
import { mapsLink, telLink, upNext, type TodayItem } from "@/lib/today";
import { cn } from "@/lib/utils";
import { AllClear, Section } from "./today-parts";

const span = (i: TodayItem) => (i.start ? `${maltaTime(i.start)}${i.end ? `–${maltaTime(i.end)}` : ""}` : null);
const where = (i: TodayItem) => [i.customer, i.site].filter(Boolean).join(" · ") || i.project?.name || null;
const KIND: Record<TodayItem["kind"], string> = { visit: "Visit", ticket: "Ticket", task: "Task", maintenance: "Maintenance" };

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
  return (
    <div className="grid gap-6 lg:grid-cols-2" data-today-view="mine">
      {attendance && (
        <Section id="punch" title="Punch" icon={Clock}>
          <Card>
            <CardContent className="grid gap-3 p-4">
              <PunchPanel compact userId={userId} last={day.lastPunch} nowMs={nowMs} noticeSeen={noticeSeen} />
              {day.allocation && (
                <p className="flex items-center gap-2 text-sm" data-today="allocation">
                  <span className="h-3 w-1 shrink-0 rounded-sm" style={{ background: day.allocation.color }} aria-hidden />
                  On <span className="font-medium">{day.allocation.name}</span>
                </p>
              )}
            </CardContent>
          </Card>
        </Section>
      )}

      {aftersales && (
        <Section id="next" title="Up next" icon={PlayCircle}>
          {next ? <UpNext item={next} /> : <AllClear>No more visits booked for you today.</AllClear>}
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
                        <span className={cn("block truncate font-medium", i.done && "line-through")}>{i.title}</span>
                        <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                          {i.project && <span className="h-3 w-1 shrink-0 rounded-sm" style={{ background: i.project.color }} aria-hidden />}
                          <span className="truncate">
                            {KIND[i.kind]}
                            {where(i) ? ` · ${where(i)}` : ""}
                            {i.done ? " · done" : ""}
                          </span>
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

      <Section id="unscheduled" title="Assigned, not scheduled" icon={CalendarX2}>
        {day.unscheduled.length || day.undatedTasks ? (
          <Card className="overflow-hidden p-0">
            <ul className="divide-y">
              {day.unscheduled.slice(0, 5).map((t) => (
                <li key={t.number}>
                  <Link href={`/aftersales/tickets/${t.number}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
                    <Wrench className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{t.subject}</span>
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
        ) : (
          <AllClear>Everything you have is booked in or dated.</AllClear>
        )}
      </Section>

      {day.update !== undefined && (
        <Section id="update" title="Daily update" icon={ClipboardPenLine}>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-4" data-today="update" data-posted={day.update ? "yes" : "no"}>
              {day.update ? (
                <>
                  <CheckCircle2 className="size-6 shrink-0 text-success" aria-hidden />
                  <p className="min-w-0 flex-1">
                    <span className="block font-semibold">Posted at {maltaTime(day.update.created_at)}</span>
                    <span className="block text-sm text-muted-foreground">Thanks — you can add another if more happened.</span>
                  </p>
                  <Button asChild variant="outline" className="h-11">
                    <Link href="/daily-update">Add another</Link>
                  </Button>
                </>
              ) : (
                <>
                  <ClipboardPenLine className="size-6 shrink-0 text-amber-600" aria-hidden />
                  <p className="min-w-0 flex-1">
                    <span className="block font-semibold">Due today</span>
                    <span className="block text-sm text-muted-foreground">What did you do today? Two minutes, with photos.</span>
                  </p>
                  <Button asChild className="h-11">
                    <Link href="/daily-update">Post today&apos;s update</Link>
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </Section>
      )}

      {extra && <div className="lg:col-span-2">{extra}</div>}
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
