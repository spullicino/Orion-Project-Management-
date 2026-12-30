import type { Metadata } from "next";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { UserAvatar } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import { hm, maltaDate, maltaTime, mapLink, OPEN_SHIFT_LIMIT_H, placeLabel, projectPlaceLabel, type Punch } from "@/lib/attendance";
import { listProjects } from "@/lib/data/projects";
import { loadLastPunches, loadOnLeave, loadTaPeople, type TaPerson } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Who's in" };
const nowMs = () => Date.now();

/** Managers: who is punched in right now, and where. */
export default async function WhosInPage() {
  const { profile } = await requireModule("attendance", "viewer");
  const supabase = await createClient();
  let people: TaPerson[], last: Punch[];
  try {
    [people, last] = await Promise.all([loadTaPeople(supabase), loadLastPunches(supabase)]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const [projects, onLeave] = await Promise.all([listProjects().catch(() => []), loadOnLeave(supabase)]);
  const leaveOf = new Map(onLeave.map((l) => [l.user_id, l]));
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const now = nowMs();
  const today = maltaDate(now);
  const byUser = new Map(last.map((p) => [p.user_id, p]));
  const isIn = (p?: Punch) => p?.kind === "in" && now - Date.parse(p.at) < OPEN_SHIFT_LIMIT_H * 3600000;
  const inNow = people.filter((p) => isIn(byUser.get(p.id))).sort((a, b) => byUser.get(a.id)!.at.localeCompare(byUser.get(b.id)!.at));
  const forgot = people.filter((p) => byUser.get(p.id)?.kind === "in" && !isIn(byUser.get(p.id)));
  const outToday = people.filter((p) => byUser.get(p.id)?.kind === "out" && maltaDate(byUser.get(p.id)!.at) === today);
  const away = people.filter((p) => leaveOf.has(p.id) && !inNow.includes(p));
  const notToday = people.filter((p) => !inNow.includes(p) && !forgot.includes(p) && !outToday.includes(p) && !leaveOf.has(p.id));

  const Person = ({ p, children }: { p: TaPerson; children?: React.ReactNode }) => (
    <li className="flex items-center gap-3 p-3">
      <UserAvatar person={p} src={p.avatar_src} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{p.name}</span>
        {children}
      </span>
    </li>
  );
  const Where = ({ punch }: { punch: Punch }) => (
    <span className={cn("block text-sm", punch.place === "on_site" ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>
      {punch.project_id && (
        <span className={cn("block", punch.project_place === "away_from_project" ? "font-medium text-amber-700 dark:text-amber-300" : "text-foreground")}>
          {projectName.get(punch.project_id) ?? "Project"}
          {projectPlaceLabel(punch) ? ` · ${projectPlaceLabel(punch)}` : ""}
        </span>
      )}
      {placeLabel(punch)}
      {punch.lat != null && punch.lng != null && (
        <>
          {" · "}
          <a href={mapLink(punch.lat, punch.lng)} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            Map
          </a>
        </>
      )}
    </span>
  );

  return (
    <>
      <PageHeader title="Who's in" description={`${inNow.length} of ${people.length} punched in right now.`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h2 id="in-now" className="mb-2 scroll-mt-20 text-base font-semibold">In now ({inNow.length})</h2>
          <Card>
            <CardContent className="p-0">
              {inNow.length ? (
                <ul className="divide-y">
                  {inNow.map((p) => {
                    const punch = byUser.get(p.id)!;
                    return (
                      <Person key={p.id} p={p}>
                        <span className="block text-sm">
                          Since {maltaTime(punch.at)}
                          {maltaDate(punch.at) !== today ? " yesterday" : ""} · {hm((now - Date.parse(punch.at)) / 60000)}
                        </span>
                        <Where punch={punch} />
                      </Person>
                    );
                  })}
                </ul>
              ) : (
                <p className="p-6 text-center text-muted-foreground">Nobody is punched in.</p>
              )}
            </CardContent>
          </Card>
        </section>
        <div className="grid content-start gap-6">
          {forgot.length > 0 && (
            <section>
              <h2 id="forgot" className="mb-2 scroll-mt-20 text-base font-semibold text-destructive">Probably forgot to punch out ({forgot.length})</h2>
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-y">
                    {forgot.map((p) => (
                      <Person key={p.id} p={p}>
                        <span className="block text-sm text-muted-foreground">
                          Punched in {maltaDate(byUser.get(p.id)!.at)} at {maltaTime(byUser.get(p.id)!.at)} — correct it in Timesheets.
                        </span>
                      </Person>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </section>
          )}
          {away.length > 0 && (
            <section>
              <h2 className="mb-2 text-base font-semibold">On leave today ({away.length})</h2>
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-y">
                    {away.map((p) => {
                      const l = leaveOf.get(p.id)!;
                      return (
                        <Person key={p.id} p={p}>
                          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <span className="size-2.5 rounded-full" style={{ background: l.color }} aria-hidden /> {l.type_name} · {l.hours} h
                          </span>
                        </Person>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            </section>
          )}
          <section>
            <h2 className="mb-2 text-base font-semibold">Punched out today ({outToday.length})</h2>
            <Card>
              <CardContent className="p-0">
                {outToday.length ? (
                  <ul className="divide-y">
                    {outToday.map((p) => (
                      <Person key={p.id} p={p}>
                        <span className="block text-sm text-muted-foreground">Out at {maltaTime(byUser.get(p.id)!.at)}</span>
                      </Person>
                    ))}
                  </ul>
                ) : (
                  <p className="p-6 text-center text-muted-foreground">Nobody yet.</p>
                )}
              </CardContent>
            </Card>
          </section>
          <section>
            <h2 id="not-in" className="mb-2 scroll-mt-20 text-base font-semibold">Not punched in today ({notToday.length})</h2>
            <Card>
              <CardContent className="p-0">
                {notToday.length ? (
                  <ul className="divide-y">
                    {notToday.map((p) => (
                      <Person key={p.id} p={p} />
                    ))}
                  </ul>
                ) : (
                  <p className="p-6 text-center text-muted-foreground">Everyone has punched today.</p>
                )}
              </CardContent>
            </Card>
          </section>
        </div>
      </div>
      {people.length <= 1 && (
        <p className="mt-6 text-sm text-muted-foreground">
          Only administrators have Time &amp; Attendance so far. Give people access in <b>Admin → Modules</b>.
        </p>
      )}
    </>
  );
}
