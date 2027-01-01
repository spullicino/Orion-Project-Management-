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
    // Prompt 22: the Week is a 7-column time grid (a column per day).
    expect(v).toContain("const weekDays = Array.from({ length: 7 }, (_, n) => addDays(viewRange(\"week\", date).from, n));");
    expect(v).toContain('const weekGrid = <div data-board-week>{grid(weekCols, "day")}</div>;');
    expect(v).toContain("sortColumns(byPerson(shown.filter((i) => i.day === date), team), nameOf)");
  });
  it("Add visit is the primary button; things open over the board", () => {
    expect(v).toContain('aria-describedby={targets.length ? undefined : "add-visit-hint"} data-primary-action>\n              <CalendarPlus aria-hidden /> Add visit');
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

// ---------------------------------------------------------------------------
// Prompt 13B
// ---------------------------------------------------------------------------
import { onBoardSlots, periodLabel, slotKind } from "@/lib/dispatch";

describe("13B · Schedule polish", () => {
  const v = src("src/components/aftersales/schedule-view.tsx");
  it("the flyout has a Close you can see (top and bottom), and phones size it to its content", () => {
    expect(v).toContain('<SheetContent title={i.title} description={k.label} hideClose className="max-md:h-auto max-md:max-h-[92dvh]" data-board-sheet>');
    expect(v).toContain('<Button variant="outline" size="icon" className="ml-auto size-11 shrink-0" aria-label="Close" data-sheet-close>');
    expect(v).toMatch(/<SheetClose asChild>\s*<Button variant="ghost" className="h-11 sm:ml-auto">\s*Close/);
    const sheet = src("src/components/ui/sheet.tsx");
    expect(sheet).toContain("{!hideClose && <SheetPrimitive.Close");
  });
  it("the rail says its period, counts what's on the board (never lists it twice), and has the same empty state", () => {
    expect(periodLabel("week", "2027-01-14", "2027-01-14")).toBe("This week · 11 Jan – 17 Jan");
    expect(periodLabel("week", "2027-01-21", "2027-01-14")).toBe("Week · 18 Jan – 24 Jan");
    expect(periodLabel("next", "2027-03-01", "2027-01-14")).toBe("Today & tomorrow");
    expect(periodLabel("day", "2027-01-14", "2027-01-14")).toBe("Today");
    expect(periodLabel("day", "2027-01-15", "2027-01-14")).toBe("Friday 15 Jan");
    // Counted from the board's own items and period: the numbers match what's on it.
    expect(onBoardSlots(items, "2027-01-14", "2027-01-14")).toEqual({ nobody: 1, maintenance: 1, tasks: 0 });
    expect(onBoardSlots(items, "2027-01-11", "2027-01-18")).toEqual({ nobody: 1, maintenance: 1, tasks: 1 });
    const mine = filterItems(items, { who: "me", project: "", type: "" }, TINA);
    expect(onBoardSlots(mine, "2027-01-11", "2027-01-18")).toEqual({ nobody: 0, maintenance: 1, tasks: 0 });
    expect(items.filter((i) => slotKind(i)).map((i) => i.key).sort()).toEqual(["b:ccc", "m:p:1:2027-01-14", "t:k2"]);
    expect(v).toContain("const counts = onBoardSlots(shown, r.from, r.to);");
    expect(v).toContain("On the board · {periodLabel(v, date, today)}");
    expect(v).toContain("Not on the board · open tickets with no visit");
    expect(v.match(/data-tray-empty/g)?.length).toBe(2);
    expect(v).not.toContain("Tasks nobody has\" items=");
    expect(v).toContain('spot={spot ? (slotKind(i) === spot ? "match" : "dim") : undefined}');
  });
  it("moving between days, views and filters shows Loading and keeps the board", () => {
    expect(v).toContain("const go = (u: string) => startTransition(() => router.push(u));");
    expect(v).toContain("{...nav(href({ view: v.value }))}");
    expect(v).toContain("onChange={(e) => go(href({ who: e.target.value }))}");
    expect(v).toContain('aria-busy={pending} data-board>');
    expect(v).toContain("<Loader2 className=\"size-4 animate-spin\" aria-hidden /> Loading…");
    expect(v).not.toMatch(/href=\{href\(/);
  });
  it("Add visit: disabled with a reason when nothing is open; Book visit waits for a ticket or plan, and says so", () => {
    expect(v).toContain("Nothing open to book a visit for — open a ticket first.");
    const d = src("src/components/aftersales/booking-dialog.tsx");
    expect(d).toContain("<SheetSubmit busy={busy} disabled={!booking && !target && !chosen} data-create-submit>");
    expect(d).toContain('hint={chosen ? undefined : "Choose the ticket or plan first — then Book visit can be pressed."}');
  });
  it("Today and Tomorrow always have their heading, even with nothing on", () => {
    const rows = agendaDays([], "2027-01-14", "2027-01-15", ["2027-01-14", "2027-01-15"]);
    expect(rows).toEqual([{ day: "2027-01-14", items: [] }, { day: "2027-01-15", items: [] }]);
    const wk = agendaDays([], "2027-01-11", "2027-01-17", ["2027-01-14", "2027-01-15"]);
    expect(wk).toEqual([{ gap: { from: "2027-01-11", to: "2027-01-13" } }, { day: "2027-01-14", items: [] }, { day: "2027-01-15", items: [] }, { gap: { from: "2027-01-16", to: "2027-01-17" } }]);
    expect(v).toContain("agendaDays(shown, from, to, [today, addDays(today, 1)])");
    expect(v).toContain("Nothing on.");
  });
  it("week cards: time on its own line, three lines of title with words kept whole, full text on hover", () => {
    expect(v).toContain('compact ? "line-clamp-3 text-xs leading-snug" : "line-clamp-2 text-sm"');
    expect(v).not.toContain("[overflow-wrap:anywhere]");
    // 22B: the hover text also lists clashes and how to move it (or why it can't be).
    expect(v).toContain('const title = [compact ? when : null, i.title, i.sub, i.kind === "leave" ? null : who, clash ? i.clashes.join(" · ") : null, hint].filter(Boolean).join("\\n");');
    expect(v).toContain("      title={title}");
  });
});
