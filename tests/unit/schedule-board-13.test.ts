import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agendaDays, boardItems, boardRange, byPerson, clashing, dayOrder, filterItems, isBoardView, needsSlot, rememberedQuery, sortColumns, type BoardItem } from "@/lib/dispatch";
import type { Booking, LeaveMark } from "@/types/aftersales";

const src = (p: string) => readFileSync(p, "utf8");
const TINA = "u-tina";
const TOM = "u-tom";
const names = (id: string) => ({ [TINA]: "Tina", [TOM]: "Tom" })[id] ?? "Someone";

// Malta is UTC+1 in winter: 08:00Z → 09:00.
const booking = (id: string, start: string, end: string, people: string[], extra: Partial<Booking> = {}) =>
  ({ id, starts_at: start, ends_at: end, people, status: "booked", mode: "onsite", ticket_id: `t-${id}`, plan_id: null, ticket: { id: `t-${id}`, number: 1000 + id.length, subject: `Job ${id}` }, plan: null, customer: { id: "c1", name: "Harbour" }, site: { id: "s1", name: "Block A", address: null }, ...extra }) as unknown as Booking;

const bookings = [
  booking("a", "2027-01-14T08:00:00Z", "2027-01-14T10:00:00Z", [TINA]),
  booking("bb", "2027-01-14T09:00:00Z", "2027-01-14T11:00:00Z", [TINA]), // clashes with a
  booking("ccc", "2027-01-14T13:00:00Z", "2027-01-14T14:00:00Z", []), // nobody on it
  booking("dddd", "2027-01-15T07:00:00Z", "2027-01-15T08:00:00Z", [TOM]),
  booking("x", "2027-01-15T07:00:00Z", "2027-01-15T08:00:00Z", [TOM], { status: "cancelled" }),
];
const leave: LeaveMark[] = [{ user_id: TOM, day: "2027-01-14", part: "day", hours: 0, name: "Tom" }];
const due = [{ key: "p:1", plan_id: "1", day: "2027-01-14", title: "Fire extinguishers", customer: "Harbour", site: null, assigned_to: TINA, booked: false, projectId: null }];
const tasks = [
  { id: "k1", title: "Order panels", due: "2027-01-14", projectId: "pr1", project: "Tower", people: [TINA], href: "/projects/pr1/board?task=k1" },
  { id: "k2", title: "Snag list", due: "2027-01-18", projectId: "pr1", project: "Tower", people: [], href: "/projects/pr1/board?task=k2" },
];
const items = boardItems({ bookings, leave, due, tasks }, names, (s) => (s === "s1" ? "pr1" : null));

describe("Prompt 13 · one merged board", () => {
  it("merges visits, maintenance due, dated tasks and leave — no cancelled visits, no invented times", () => {
    expect(items.map((i) => i.kind).sort()).toEqual(["leave", "maintenance", "task", "task", "visit", "visit", "visit", "visit"]);
    const a = items.find((i) => i.key === "b:a")!;
    expect([a.day, a.start, a.end]).toEqual(["2027-01-14", "09:00", "11:00"]);
    expect(items.filter((i) => i.kind !== "visit").every((i) => i.start === null && i.end === null)).toBe(true);
    expect(a.projectId).toBe("pr1"); // the site belongs to a project
  });
  it("a day in time order: off first, then the day's tasks and maintenance, then visits by time", () => {
    const d = dayOrder(items.filter((i) => i.day === "2027-01-14"));
    expect(d.map((i) => i.kind)).toEqual(["leave", "task", "maintenance", "visit", "visit", "visit"]);
    expect(d.filter((i) => i.start).map((i) => i.start)).toEqual(["09:00", "10:00", "14:00"]);
  });
  it("Today & tomorrow, and empty days fold into one line", () => {
    expect(boardRange("next", "2027-03-01", "2027-01-14")).toEqual({ from: "2027-01-14", to: "2027-01-15" });
    expect(boardRange("week", "2027-01-14", "2027-01-14")).toEqual({ from: "2027-01-11", to: "2027-01-17" });
    const rows = agendaDays(items, "2027-01-11", "2027-01-18");
    expect(rows).toEqual([
      { gap: { from: "2027-01-11", to: "2027-01-13" } },
      expect.objectContaining({ day: "2027-01-14" }),
      expect.objectContaining({ day: "2027-01-15" }),
      { gap: { from: "2027-01-16", to: "2027-01-17" } },
      expect.objectContaining({ day: "2027-01-18" }),
    ]);
    expect(isBoardView("next") && isBoardView("week") && !isBoardView("year")).toBe(true);
  });
  it("clashes: double-booked, and booked while off — said in words", () => {
    const withLeave = boardItems({ bookings: [booking("t", "2027-01-14T08:00:00Z", "2027-01-14T09:00:00Z", [TOM])], leave, due: [], tasks: [] }, names);
    expect(withLeave[0].clashes).toEqual(["Tom: day off that day"]);
    expect(clashing(items).map((i) => i.key).sort()).toEqual(["b:a", "b:bb"]);
    expect(items.find((i) => i.key === "b:a")!.clashes).toEqual(["Tina is already booked 10:00–12:00"]);
  });
  it("Day by technician: busiest first, Not given to anyone first, free people still shown", () => {
    const day = items.filter((i) => i.day === "2027-01-14");
    const cols = sortColumns(byPerson(day, [TINA, TOM, "u-free"]), names);
    expect(cols.map((c) => [c.person, c.items.length])).toEqual([[null, 1], [TINA, 4], [TOM, 1], ["u-free", 0]]);
  });
  it("Needs a slot: nobody on it, maintenance not booked, tickets with no visit, tasks nobody has", () => {
    const n = needsSlot(items, [{ id: "t-a", number: 1, subject: "Booked", customer: null, assigned_to: TINA }, { id: "t-z", number: 2, subject: "Waiting", customer: null, assigned_to: null }], bookings);
    expect(n.nobody.map((i) => i.key)).toEqual(["b:ccc"]);
    expect(n.maintenance.map((i) => i.title)).toEqual(["Fire extinguishers"]);
    expect(n.tickets.map((t) => t.id)).toEqual(["t-z"]);
    expect(n.tasks.map((i) => i.title)).toEqual(["Snag list"]);
  });
  it("filters: whose, type and project — and what's remembered", () => {
    const f = (who: string, type: BoardItem["kind"] | "" = "", project = "") => filterItems(items, { who, type, project }, TINA).map((i) => i.key);
    expect(f("me").every((k) => items.find((i) => i.key === k)!.people.includes(TINA))).toBe(true);
    expect(f("all", "task")).toEqual(["t:k1", "t:k2"]);
    expect(f("all", "", "pr1").length).toBe(6); // visits at the project's site + its tasks
    expect(f(TOM, "leave")).toEqual(["l:u-tom:2027-01-14:day"]);
    expect(rememberedQuery({ view: "day", who: "all", project: "pr1", type: "visit" })).toBe("view=day&who=all&project=pr1&type=visit");
    expect(rememberedQuery({ view: null, who: "me" })).toBe("who=me");
  });
});

describe("Prompt 13 · the Schedule page", () => {
  const v = src("src/components/aftersales/schedule-view.tsx");
  const page = src("src/app/(app)/schedule/page.tsx");
  it("phones open on Today & tomorrow, computers on the 7-column Week", () => {
    expect(page).toContain("const view: BoardView | null = isBoardView(asked) ? asked : null; // null: by screen");
    expect(v).toContain('<div className="md:hidden">{agenda(today, addDays(today, 1))}</div>');
    expect(v).toContain('<div className="grid min-w-[44rem] grid-cols-7 gap-1.5">');
    expect(v).toContain("sortColumns(byPerson(shown.filter((i) => i.day === date), team), nameOf)");
  });
  it("Add visit is the primary button; things open over the board", () => {
    expect(v).toContain("data-primary-action>\n            <CalendarPlus aria-hidden /> Add visit");
    expect(v).toContain("const openItem = (i: BoardItem) => (i.bookingId ? setOpen(i.bookingId) : setSheet(i));");
    expect(v).toContain("<Sheet open onOpenChange={(o) => !o && onClose()}>");
  });
  it("filters ride along every link and are remembered (cookie); the address wins", () => {
    expect(v).toContain("document.cookie = `${BOARD_COOKIE}=${rememberedQuery({ view: chosen, who, project, type })}; path=/; max-age=31536000; samesite=lax`;");
    expect(v).toContain("if (pr) q.set(\"project\", pr);");
    expect(page).toContain("const pick = (k: string) => sp[k] ?? (sp.view || sp.who ? undefined : saved.get(k) ?? undefined);");
  });
  it("data stays behind its permissions: tasks through the signed-in client, tickets only for Aftersales technicians", () => {
    expect(page).not.toContain("createAdminClient");
    expect(page).toContain('.from("tasks")');
    expect(page).toContain("if (canWork && loaded) {");
    expect(page).toContain('supabase.rpc("get_general_tasks", { p_all: seesAll })');
  });
});

describe("Prompt 13 · clashes stay clear without pushing the board down", () => {
  it("one line naming who (Show lists them); the visits stay outlined red on the board", () => {
    const v = src("src/components/aftersales/schedule-view.tsx");
    expect(v).toContain("const clashOpen = showClashes || clashes.length <= 1;");
    expect(v).toContain('<span className="truncate">· {clashPeople.join(", ")}</span>');
    expect(v).toContain('clash && "border-destructive ring-1 ring-destructive"');
  });
});
