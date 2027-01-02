import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AFTERSALES_ITEM, CUSTOMERS_AND_SITES, sidebarGroups, moreNav } from "@/components/layout/nav-items";
import {
  AFTERSALES_TABS,
  bookingHref,
  clientHref,
  MAINT_COLUMNS,
  nextVisitByClient,
  shortWhen,
  sortMaintTable,
  TICKET_FIELDS,
  TICKET_MEANS,
  VISIT_FIELDS,
  VISIT_MEANS,
  visitBuckets,
} from "@/lib/aftersales-model";
import { everyMonths, MAINT_SORTS, sortMaint } from "@/lib/list-views";
import type { Booking, MaintListItem } from "@/types/aftersales";

const src = (p: string) => readFileSync(p, "utf8");
const booking = (b: Partial<Booking>): Booking => ({
  id: Math.random().toString(36),
  ticket_id: null,
  plan_id: null,
  starts_at: "2027-01-14T08:00:00Z",
  ends_at: "2027-01-14T09:00:00Z",
  mode: "onsite",
  note: null,
  status: "booked",
  visit_id: null,
  created_by: null,
  people: [],
  ticket: null,
  plan: null,
  customer: null,
  site: null,
  customer_email: null,
  emailed_at: null,
  email_to: null,
  email_error: null,
  ...b,
});

describe("Prompt 12 · naming: Visits (not a second Schedule), one Clients & sites", () => {
  it("Aftersales tabs: Tickets · Visits · Maintenance · Report · Settings — no Schedule, no customer list", () => {
    expect(AFTERSALES_TABS.map((t) => t.label)).toEqual(["Tickets", "Visits", "Maintenance", "Report", "Settings"]);
    expect(AFTERSALES_TABS.map((t) => t.href)).toContain("/aftersales/visits");
    expect(src("src/components/aftersales/aftersales-tabs.tsx")).toContain("const TABS = aftersalesTabsFor(canManage);");
    expect(CUSTOMERS_AND_SITES).toBe("Clients & sites");
  });
  it("each label once across the menu and the Aftersales tabs, for every person with Aftersales", () => {
    for (const role of ["basic", "technician", "manager", "admin"] as const) {
      const menu = sidebarGroups({ role, aftersales: true, attendance: true }).flatMap((g) => g.items.map((i) => i.label));
      const all = [...menu, ...AFTERSALES_TABS.map((t) => t.label)];
      expect(all.filter((l) => l === "Schedule"), role).toHaveLength(1); // the calendar (📅)
      expect(all.filter((l) => l === "Clients & sites"), role).toHaveLength(1);
      expect(all.some((l) => /^Customers/.test(l)), role).toBe(false);
      expect(moreNav({ role, aftersales: true }).filter((i) => i.href === "/clients").map((i) => i.label), role).toEqual(["Clients & sites"]);
    }
    expect(AFTERSALES_ITEM.label).toBe("Aftersales");
  });
  it("old addresses still work: they redirect, keeping the query", () => {
    const old = src("src/app/(app)/aftersales/customers/page.tsx");
    expect(old).toContain("redirect(`/clients${q.size ? `?${q}` : \"\"}`)");
    expect(src("src/app/(app)/aftersales/customers/[id]/page.tsx")).toContain("redirect(`/clients/${encodeURIComponent(id)}${q.size ? `?${q}` : \"\"}`)");
    expect(src("src/app/(app)/aftersales/schedule/page.tsx")).toContain("redirect(`/schedule${q.size ? `?${q}` : \"\"}`)");
    expect(src("src/app/(app)/clients/combine/page.tsx")).toContain('redirect("/clients")');
    expect(clientHref("abc")).toBe("/clients/abc");
  });
  it("Clients & sites: everyone with Aftersales or CRM (any role); managers without either see Project customers", () => {
    const page = src("src/app/(app)/clients/page.tsx");
    expect(page).toContain('if (aftersales || crm) return <AftersalesClients openNew={sp.new === "1"} aftersales={!!aftersales} crm={!!crm} />;');
    expect(page).toContain('const me = await requireRole("manager");');
    // Tickets and visits only with Aftersales (CRM alone: the clients, contacts and sites).
    expect(page).toContain("aftersales ? supabase.from(\"as_tickets\")");
    const one = src("src/app/(app)/clients/[id]/page.tsx");
    expect(one).toContain('if (!aftersales && !crmLevel) redirect("/home?denied=1");');
    expect(one).toContain("aftersales ? loadTickets(");
    for (const f of ["ticket-view", "customers-view", "maint-plan-view"]) expect(src(`src/components/aftersales/${f}.tsx`), f).not.toContain("/aftersales/customers");
  });
});

describe("Prompt 12 · Ticket = the problem, Visit = one trip", () => {
  it("the words are fixed and shown where they're used", () => {
    expect(TICKET_FIELDS).toEqual(["Problem", "Client", "Site", "Asset", "Priority", "SLA", "Owner", "Outcome"]);
    expect(VISIT_FIELDS).toEqual(["Date & time", "Technician", "Travel & arrival", "Work done", "Photos", "Materials", "Sign-off"]);
    const ticket = src("src/components/aftersales/ticket-view.tsx");
    expect(ticket).toContain("{TICKET_MEANS}");
    for (const l of ["Problem type", "<span>Client</span>", ">Asset</dt>", ">Owner</dt>", ">Outcome</dt>", ">SLA</dt>"]) expect(ticket, l).toContain(l);
    expect(src("src/app/(app)/aftersales/tickets/[number]/page.tsx")).toContain("{VISIT_MEANS}");
    const visit = src("src/components/aftersales/visit-view.tsx");
    for (const l of ["Date &amp; time", '"Technician" : "Technicians"', ">Sign-off</dt>", '{remote ? "Time" : "Travel & arrival"}', "Work done", "Materials used", '"Photos"'])
      expect(visit, l).toContain(l);
    expect(TICKET_MEANS).toMatch(/^A ticket is the problem/);
    expect(VISIT_MEANS).toMatch(/^A visit is one trip/);
  });
  it("ticket page: Schedule visit is the first action; Visits come first on phones; long conversations fold", () => {
    const t = src("src/components/aftersales/ticket-view.tsx");
    expect(t).toContain('<Button onClick={scheduleVisit} data-primary-action data-header-schedule>');
    expect(t).toContain('<Button variant={showSchedule ? "outline" : "default"} onClick={startReply}');
    expect(t).toContain('const showSchedule = canSchedule && !!visits && ticket.status !== "closed" && ticket.status !== "resolved";');
    expect(t.indexOf('id="ticket-visits"')).toBeLessThan(t.indexOf("data-ticket-card"));
    expect(t.indexOf("data-ticket-card")).toBeLessThan(t.indexOf('id="ticket-conversation"'));
    expect(t).toContain("lg:col-start-2 lg:row-span-2 lg:row-start-1");
    expect(t).toContain("const RECENT_MESSAGES = 6;");
    expect(t).toContain("conversation.slice(hiddenCount).map((m) => (");
    const b = src("src/components/aftersales/bookings-section.tsx");
    expect(b).toContain('{primary ? "Schedule visit" : "Book a visit"}');
    expect(b).toContain("window.addEventListener(SCHEDULE_VISIT_EVENT, open);");
    const page = src("src/app/(app)/aftersales/tickets/[number]/page.tsx");
    expect(page).toMatch(/<BookingsSection\s+primary\s+embedded/);
    expect(page).toContain('.eq("open_ticket_id", ticket.id)');
    expect(src("src/components/aftersales/visits-section.tsx")).toContain("Start a visit now");
  });
});

describe("Prompt 12 · Visits page", () => {
  const today = "2027-01-14";
  it("today, coming up, and past bookings nobody started; cancelled never shown", () => {
    const rows = [
      booking({ id: "t", starts_at: "2027-01-14T08:00:00Z" }),
      booking({ id: "u", starts_at: "2027-01-20T08:00:00Z" }),
      booking({ id: "m", starts_at: "2027-01-10T08:00:00Z" }),
      booking({ id: "d", starts_at: "2027-01-10T08:00:00Z", status: "done" }),
      booking({ id: "c", starts_at: "2027-01-20T09:00:00Z", status: "cancelled" }),
    ];
    const b = visitBuckets(rows, today);
    expect([b.today, b.upcoming, b.missed].map((x) => x.map((r) => r.id))).toEqual([["t"], ["u"], ["m"]]);
  });
  it("a booking opens its visit report once started, else its ticket, else its plan", () => {
    const ticket = { id: "x", number: 42, subject: "Leak", status: "assigned" as const };
    expect(bookingHref({ visit_id: "v1", ticket, plan: null })).toBe("/aftersales/tickets/42/visits/v1");
    expect(bookingHref({ visit_id: null, ticket, plan: null })).toBe("/aftersales/tickets/42");
    expect(bookingHref({ visit_id: null, ticket: null, plan: { id: "p", title: "AC", kind: "visit" } })).toBe("/aftersales/maintenance/p");
  });
  it("page: Aftersales only; Book a visit and the calendar are one tap", () => {
    const p = src("src/app/(app)/aftersales/visits/page.tsx");
    expect(p).toContain('await requireModule("aftersales")');
    const v = src("src/components/aftersales/visits-home.tsx");
    expect(v).toContain('<Link href="/schedule?book=1" data-visits-book>');
    expect(v).toContain('<Link href="/schedule">');
    for (const s of ['"Today"', '"Coming up · next 30 days"', '"Booked but not started"', "Done · last 14 days"]) expect(v, s).toContain(s);
  });
});

describe("Prompt 12 · Clients & sites rows: open tickets (work queue) and next visit", () => {
  it("next visit: the soonest booked one from now, per client", () => {
    const acme = { id: "acme", name: "Acme" };
    const next = nextVisitByClient(
      [
        booking({ customer: acme, starts_at: "2027-01-20T08:00:00Z" }),
        booking({ customer: acme, starts_at: "2027-01-16T08:00:00Z" }),
        booking({ customer: acme, starts_at: "2027-01-01T08:00:00Z" }), // past
        booking({ customer: { id: "b", name: "B" }, starts_at: "2027-01-18T08:00:00Z", status: "done" }),
      ],
      "2027-01-14T10:00:00Z",
    );
    expect(next).toEqual({ acme: "2027-01-16T08:00:00Z" });
    expect(shortWhen("2027-01-14T08:30:00Z", "2027-01-14")).toBe("Today 09:30"); // Malta time
    expect(shortWhen("2027-01-15T13:00:00Z", "2027-01-14")).toBe("Tomorrow 14:00");
    expect(shortWhen("2027-01-21T13:00:00Z", "2027-01-14")).toBe("Thu 21 Jan");
  });
  it("rows show both, and the open count opens that client's tickets", () => {
    const v = src("src/components/aftersales/customers-view.tsx");
    expect(v).toContain('<Link href={`/aftersales?customer=${c.id}`}');
    expect(v).toContain("Next visit {shortWhen(nextVisits[c.id], today)}");
    expect(v).toContain('<span>{aftersales && "Next visit"}</span>');
    expect(src("src/app/(app)/clients/page.tsx")).toContain("nextVisits={nextVisitByClient(bookings, nowIso())}");
  });
});

describe("Prompt 12 · Maintenance table on computers, cards on phones", () => {
  type Row = { title: string; customer: string; site: string | null; due: string | null; everyMonths: number | null };
  const rows: Row[] = [
    { title: "AC service", customer: "Borg", site: "Mosta", due: "2027-02-01", everyMonths: 6 },
    { title: "Extinguishers", customer: "Acme", site: null, due: "2027-01-02", everyMonths: 12 },
    { title: "Lift", customer: "Camilleri", site: "Qormi", due: null, everyMonths: 1 },
    { title: "Once", customer: "Zammit", site: null, due: "2027-01-20", everyMonths: null },
  ];
  it("sorts by due (overdue first; no date last both ways), client & site, frequency and plan", () => {
    expect(sortMaintTable(rows, "due").map((r) => r.title)).toEqual(["Extinguishers", "Once", "AC service", "Lift"]);
    expect(sortMaintTable(rows, "due", "desc").map((r) => r.title)).toEqual(["AC service", "Once", "Extinguishers", "Lift"]);
    expect(sortMaintTable(rows, "client").map((r) => r.customer)).toEqual(["Acme", "Borg", "Camilleri", "Zammit"]);
    expect(sortMaintTable(rows, "frequency").map((r) => r.title)).toEqual(["Lift", "AC service", "Extinguishers", "Once"]);
    expect(sortMaintTable(rows, "title", "desc")[0].title).toBe("Once");
    expect(MAINT_COLUMNS.map((c) => c.label)).toEqual(["Plan", "Client & site", "Frequency", "Due"]);
  });
  it("frequency in months; the phone sort list has it too", () => {
    const p = (every_unit: MaintListItem["every_unit"], every_count: number | null) => ({ every_unit, every_count });
    expect([everyMonths(p("months", 6)), everyMonths(p("years", 1)), everyMonths(p(null, null))]).toEqual([6, 12, null]);
    expect(everyMonths(p("weeks", 2))!).toBeCloseTo(0.46, 1);
    expect(MAINT_SORTS.map((s) => s.key)).toContain("frequency");
    const plan = (title: string, every_unit: MaintListItem["every_unit"], every_count: number | null) => ({ title, every_unit, every_count }) as MaintListItem;
    expect(sortMaint([plan("Yearly", "years", 1), plan("Once", null, null), plan("Monthly", "months", 1)], "frequency").map((x) => x.title)).toEqual(["Monthly", "Yearly", "Once"]);
  });
  it("table from lg up (sortable headers, Book visit); cards below lg; Book visit opens the Schedule's form for that plan", () => {
    const m = src("src/components/aftersales/maintenance-view.tsx");
    expect(m).toContain('<div className="hidden lg:block">');
    expect(m).toContain('<div className="@container grid gap-6 lg:hidden">');
    expect(m).toContain('aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"}');
    expect(m).toContain("<Link href={bookHref(p.id, due, today, back)} data-maint-book>");
    expect(m).toContain('canBook && p.status === "active" && p.kind !== "renewal"');
    expect(src("src/app/(app)/aftersales/maintenance/page.tsx")).toContain('canBook={hasRole(profile.role, "technician")}');
    expect(src("src/app/(app)/schedule/page.tsx")).toContain("bookPlan={sp.plan && UUID.test(sp.plan) ? sp.plan : null}");
    expect(src("src/components/aftersales/schedule-view.tsx")).toContain("target: bookPlan ? targets.find((t) => t.plan_id === bookPlan) : undefined");
  });
});

// ---------------------------------------------------------------------------
// Prompt 12B
// ---------------------------------------------------------------------------
import { hideCidPlaceholders } from "@/lib/aftersales";
import { maintSortOptions } from "@/lib/list-views";
import { previewText } from "@/lib/today";
import { sortChip } from "@/components/lists/list-controls";
import { bookHref } from "@/lib/aftersales-model";

describe("12B · Clients wording, next visit, cid placeholders", () => {
  it("Aftersales labels say Client, not Customer", () => {
    const checks: [string, string[], string[]][] = [
      ["src/components/aftersales/ticket-view.tsx", ['label: "Client and site"', 'label: "Open the client"', "No client yet", ">Client last wrote<"], ['label: "Customer and site"', "Open the customer"]],
      ["src/components/aftersales/customer-picker.tsx", ['"Choose or add a client"', '"New client" : "Choose a client"', "All clients", "New client"], ["All customers", '"Choose a customer"']],
      ["src/components/aftersales/customers-view.tsx", ['"Edit client" : "New client"', "/> Clients & sites", '"Client deleted"'], ['"New customer"', "/> Customers\n"]],
      ["src/components/aftersales/new-ticket-dialog.tsx", ['label="Client"'], ['label="Customer"']],
      ["src/components/aftersales/maint-plan-dialog.tsx", ['label="Client" required', '"Choose the client"'], ['label="Customer"']],
      ["src/components/aftersales/booking-card.tsx", [">Client</dt>", ">Client email</dt>"], [">Customer</dt>"]],
      ["src/components/aftersales/maintenance-view.tsx", ['"Client", "Site"', "for your clients"], ['"Customer", "Site"']],
    ];
    for (const [f, has, not] of checks) {
      const s = src(f);
      for (const h of has) expect(s, `${f} has ${h}`).toContain(h);
      for (const n of not) expect(s, `${f} not ${n}`).not.toContain(n);
    }
    expect(MAINT_SORTS.find((o) => o.key === "customer")!.label).toBe("Client A–Z");
  });
  it("next visit is plain text (it's inside the row's link, which opens the client)", () => {
    const v = src("src/components/aftersales/customers-view.tsx");
    expect(v).toContain('<span className="flex items-center gap-1 text-xs text-foreground @[56rem]:hidden" data-next-visit>');
    expect(v).toContain('<span className="text-foreground">{shortWhen(nextVisits[c.id], today)}</span>');
    expect(v).not.toMatch(/data-next-visit[^>]*text-primary/);
  });
  it("[cid:…] codes from pasted email pictures are hidden in messages and previews", () => {
    const body = "Hi,\n\nSee the photo [cid:image001.png@01DB5A2C.4F3E1B20] of the leak.\n\n[cid:image002.jpg@01DB]\n\n\nThanks";
    expect(hideCidPlaceholders(body)).toBe("Hi,\n\nSee the photo of the leak.\n\nThanks");
    expect(hideCidPlaceholders("No pictures here.")).toBe("No pictures here.");
    expect(previewText("New reply: [cid:image001.png@01D] Lights are out")).toBe("New reply: Lights are out");
    expect(src("src/components/aftersales/ticket-view.tsx")).toContain("{hideCidPlaceholders(m.body)}");
  });
});

describe("12B · Maintenance sort direction and Book visit", () => {
  it("the dropdown and chip say the direction", () => {
    expect(maintSortOptions("asc")).toBe(MAINT_SORTS);
    expect(maintSortOptions("desc").map((o) => o.label)).toEqual(["Due date · latest first", "Client Z–A", "Plan Z–A", "Least frequent"]);
    const off = () => {};
    expect(sortChip(maintSortOptions("asc"), "due", "due", off)).toEqual([]);
    expect(sortChip(maintSortOptions("desc"), "due", "due", off, true).map((c) => c.label)).toEqual(["Sorted: Due date · latest first"]);
    expect(sortChip(maintSortOptions("desc"), "customer", "due", off, true).map((c) => c.label)).toEqual(["Sorted: Client Z–A"]);
    const m = src("src/components/aftersales/maintenance-view.tsx");
    expect(m).toContain("<SortSelect value={sort} options={sortOptions}");
    expect(m).toContain('sortChip(sortOptions, sort, "due", () => setUrl({ sort: null, dir: null }), dir === "desc")');
    expect(m).toContain("orderPlans(active, sort, dir).map((p) => ("); // phones follow the same order
  });
  it("Book visit: the plan's due date (today if past), and Cancel returns to Maintenance", () => {
    const B = "&back=%2Faftersales%2Fmaintenance";
    expect(bookHref("p1", "2027-03-01", "2027-01-14")).toBe(`/schedule?book=1&plan=p1&date=2027-03-01${B}`);
    expect(bookHref("p1", "2027-01-02", "2027-01-14")).toBe(`/schedule?book=1&plan=p1&date=2027-01-14${B}`);
    expect(bookHref("p1", null, "2027-01-14")).toBe(`/schedule?book=1&plan=p1&date=2027-01-14${B}`);
    const sv = src("src/components/aftersales/schedule-view.tsx");
    expect(sv).toContain("openBook && canWork ? { date: date > today ? date : today, target:");
    expect(sv).toContain("if (saved !== true && returnTo) router.push(returnTo);");
    expect(src("src/app/(app)/schedule/page.tsx")).toContain("returnTo={maintenanceReturn(sp.back)}");
    const d = src("src/components/aftersales/booking-dialog.tsx");
    expect(d).toContain("onClose(true);");
    expect(d).toContain("onClose={() => onClose()}");
  });
});

describe("12B · one Schedule visit button; visit title and Sign-off", () => {
  it("computers: the header's; phones: the Visits card's (hidden from md when the header has one)", () => {
    expect(src("src/components/aftersales/bookings-section.tsx")).toContain('className={cn(primary && "h-11", inHeader && "md:hidden")}');
    expect(src("src/app/(app)/aftersales/tickets/[number]/page.tsx")).toContain('inHeader={canWork && ticket.status !== "closed" && ticket.status !== "resolved"}');
    // Same rule as the header button.
    expect(src("src/components/aftersales/ticket-view.tsx")).toContain('const showSchedule = canSchedule && !!visits && ticket.status !== "closed" && ticket.status !== "resolved";');
  });
  it("the tab says the ticket and visit; the page has a Sign-off section (also once locked)", () => {
    const page = src("src/app/(app)/aftersales/tickets/[number]/visits/[visitId]/page.tsx");
    expect(page).toContain("export async function generateMetadata(");
    expect(page).toContain('return { title: `${ticketRef(Number(number))} · Visit${data?.number ? ` ${data.number}` : ""}` };');
    const v = src("src/components/aftersales/visit-view.tsx");
    expect(v).toContain('<CardTitle className="text-base">Sign-off</CardTitle>');
    expect(v).toContain('<h2 className="text-base font-semibold">Sign-off</h2>');
    expect(v).toContain('"Not finished yet (no signature needed)"');
  });
});

// ---------------------------------------------------------------------------
// Prompt 12C
// ---------------------------------------------------------------------------
import { maintenanceReturn } from "@/lib/aftersales-model";

describe("12C · Cancel returns to Maintenance as it was; sort name fits; Client in New ticket", () => {
  it("Book visit carries this list's address; only a Maintenance address is accepted back", () => {
    const back = "/aftersales/maintenance?sort=customer&dir=desc&type=equipment&q=fire+ext";
    const href = bookHref("p1", "2027-03-01", "2027-01-14", back);
    expect(href).toBe("/schedule?book=1&plan=p1&date=2027-03-01&back=%2Faftersales%2Fmaintenance%3Fsort%3Dcustomer%26dir%3Ddesc%26type%3Dequipment%26q%3Dfire%2Bext");
    // What the Schedule page reads (Next decodes the query once).
    expect(maintenanceReturn(new URLSearchParams(href.split("?")[1]).get("back"))).toBe(back);
    expect(bookHref("p1", null, "2027-01-14")).toBe("/schedule?book=1&plan=p1&date=2027-01-14&back=%2Faftersales%2Fmaintenance");
    expect(maintenanceReturn("maintenance")).toBe("/aftersales/maintenance"); // links from 12B
    for (const badBack of ["https://evil.example", "//evil.example", "/admin", "/aftersales/maintenance/../admin", "/aftersales/maintenance?x=<script>", "javascript:alert(1)", ""]) expect(maintenanceReturn(badBack), badBack).toBeNull();
    expect(maintenanceReturn(undefined)).toBeNull();
    const m = src("src/components/aftersales/maintenance-view.tsx");
    expect(m).toContain('back={`/aftersales/maintenance${params.toString() ? `?${params}` : ""}`}');
    expect(m).toContain("<Link href={bookHref(p.id, due, today, back)} data-maint-book>");
    expect(src("src/app/(app)/schedule/page.tsx")).toContain("returnTo={maintenanceReturn(sp.back)}");
  });
  it("the sort dropdown is wide enough for “Due date · latest first”", () => {
    expect(src("src/components/aftersales/maintenance-view.tsx")).toContain('onChange={(k) => setUrl({ sort: k === "due" ? null : k, dir: null })} className="md:w-80" />');
    expect(src("src/components/lists/list-controls.tsx")).toContain('<label className={cn("relative block md:w-60", className)}>'); // cn: the wider width wins
  });
  it("New ticket (also from a client's page) says Client; wording about the person stays", () => {
    const d = src("src/components/aftersales/new-ticket-dialog.tsx");
    expect(d).toContain('<Field id="nt-customer" label="Client"');
    expect(d).toContain('label="What did the client report?"');
    expect(d).toContain("This client has no sites yet (add them on the client's page).");
    expect(d).not.toMatch(/label="[^"]*[Cc]ustomer/);
    const pk = src("src/components/aftersales/customer-picker.tsx");
    expect(pk).toContain("} Add client");
    expect(pk).toContain('aria-label="Type of client"');
    expect(src("src/components/layout/nav-items.ts")).toContain('description: "For this client"');
    // Intentional: about the person, not the record.
    expect(src("src/lib/aftersales.ts")).toMatch(/Waiting for (the )?customer/i);
    expect(src("src/components/aftersales/visit-view.tsx")).toContain("Customer's signature");
  });
});
