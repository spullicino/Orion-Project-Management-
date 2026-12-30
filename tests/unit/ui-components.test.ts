import { Inbox } from "lucide-react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips, nextSelection } from "@/components/ui/filter-chips";
import { SectionTabs, activeTabIndex } from "@/components/ui/section-tabs";
import { StatusBadge } from "@/components/ui/status-badge";
import { PROJECT_STATUS, TICKET_STATUS } from "@/lib/status";

vi.mock("next/navigation", () => ({ usePathname: () => "/aftersales/tickets/1010" }));

/*
 * The project's tests run in Node (no browser DOM, no testing-library), so these
 * render the components to HTML and check the markup, and test the selection
 * logic directly. Clicks, keyboard and scrolling are checked in a browser.
 */
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("StatusBadge", () => {
  it("uses lib/status labels and tones, in two sizes", () => {
    const s = html(h(StatusBadge, { status: TICKET_STATUS.waiting }));
    expect(s).toContain("Waiting for customer");
    expect(s).toContain(TICKET_STATUS.waiting.tone);
    expect(s).toContain("h-6");
    expect(html(h(StatusBadge, { status: PROJECT_STATUS.on_hold, size: "default" }))).toContain("h-7");
  });
  it("hex statuses get a dot plus the word, and an optional screen-reader prefix", () => {
    const s = html(h(StatusBadge, { label: "Working on it", color: "#f59e0b", srPrefix: "Status" }));
    expect(s).toContain("background-color:#f59e0b");
    expect(s).toContain('aria-hidden="true"');
    expect(s).toContain('<span class="sr-only">Status: </span>Working on it');
  });
});

describe("EmptyState", () => {
  it("title only", () => {
    const s = html(h(EmptyState, { title: "No tickets yet" }));
    expect(s).toContain("No tickets yet");
    expect(s).toContain("border-dashed");
    expect(s).not.toContain("<a");
    expect(s).not.toContain("<button");
  });
  it("icon, description, a blue link and an outline button", () => {
    const s = html(h(EmptyState, { title: "Nothing due", description: "You're all caught up.", icon: Inbox, action: { label: "New ticket", href: "/aftersales?new=1" }, secondaryAction: { label: "Clear filters", onClick: () => {} } }));
    expect(s).toContain("You&#x27;re all caught up.");
    expect(s).toMatch(/<a[^>]*href="\/aftersales\?new=1"[^>]*>New ticket<\/a>/);
    expect(s).toMatch(/<a[^>]*class="[^"]*bg-primary/);
    expect(s).toMatch(/<button(?=[^>]*type="button")(?=[^>]*border-input)[^>]*>Clear filters<\/button>/);
    expect(s).toContain("<svg");
  });
});

describe("FilterChips", () => {
  const opts = [
    { value: "open", label: "Open", count: 12 },
    { value: "mine", label: "Mine", count: 0 },
    { value: "done", label: "Done", disabled: true },
  ] as const;
  type V = (typeof opts)[number]["value"];
  const options = opts.map((o) => ({ ...o })) as { value: V; label: string; count?: number; disabled?: boolean }[];

  it("single select: picks one; tapping it again keeps it unless clearable", () => {
    expect(nextSelection(options, "open", "mine", false)).toBe("mine");
    expect(nextSelection(options, "open", "open", false)).toBe("open");
    expect(nextSelection(options, "open", "open", false, true)).toBeNull();
    expect(nextSelection(options, null, "open", false)).toBe("open");
  });
  it("multi select: toggles, in the options' order", () => {
    expect(nextSelection(options, [], "done", true)).toEqual(["done"]);
    expect(nextSelection(options, ["done"], "open", true)).toEqual(["open", "done"]);
    expect(nextSelection(options, ["open", "done"], "open", true)).toEqual(["done"]);
  });
  it("renders a labelled group of toggle buttons with counts, selected and disabled states", () => {
    const s = html(h(FilterChips<V>, { label: "Ticket view", options, value: "open", onChange: () => {} }));
    expect(s).toContain('role="group" aria-label="Ticket view"');
    expect(s.match(/<button/g)).toHaveLength(3);
    expect(s).toMatch(/aria-pressed="true"[^>]*>Open<span[^>]*>12<\/span>/);
    expect(s).toMatch(/aria-pressed="false"[^>]*>Mine<span[^>]*>0<\/span>/);
    expect(s).toMatch(/aria-pressed="false" disabled=""[^>]*>Done<\/button>/);
    expect(s).toContain("h-11"); // 44 px on phones
    expect(s).toContain("overflow-x-auto");
    expect(s).toContain("focus-visible:ring-2");
  });
  it("multi-select renders every picked chip as pressed", () => {
    const s = html(h(FilterChips<V>, { multiple: true, label: "Status", options, value: ["open", "mine"], onChange: () => {} }));
    expect(s.match(/aria-pressed="true"/g)).toHaveLength(2);
  });
});

describe("SectionTabs", () => {
  const tabs = [
    { href: "/aftersales", label: "Tickets", count: 7, match: (p: string) => p === "/aftersales" || p.startsWith("/aftersales/tickets") },
    { href: "/aftersales/maintenance", label: "Maintenance", count: 0 },
    { href: "/aftersales/customers", label: "Customers & sites", count: 0, showZero: true },
    { href: "/projects/p/board", label: "Board", exact: true },
  ];
  it("finds the open tab: custom match, prefix, or exact", () => {
    expect(activeTabIndex(tabs, "/aftersales/tickets/1010")).toBe(0);
    expect(activeTabIndex(tabs, "/aftersales/maintenance/abc")).toBe(1);
    expect(activeTabIndex(tabs, "/aftersales/customersx")).toBe(-1);
    expect(activeTabIndex(tabs, "/projects/p/board")).toBe(3);
    expect(activeTabIndex(tabs, "/projects/p/board/x")).toBe(-1);
  });
  it("renders links in a labelled nav, the open one marked, counts hidden at 0 unless asked", () => {
    const s = html(h(SectionTabs, { tabs, label: "Aftersales" }));
    expect(s).toContain('<nav aria-label="Aftersales"');
    expect(s.match(/aria-current="page"/g)).toHaveLength(1);
    expect(s).toMatch(/<a(?=[^>]*aria-current="page")(?=[^>]*href="\/aftersales")[^>]*>Tickets<span[^>]*>7<\/span>/);
    expect(s).toMatch(/>Maintenance<\/a>/);
    expect(s).toMatch(/>Customers &amp; sites<span[^>]*>0<\/span>/);
    expect(s).toContain("h-12"); // phones
    expect(s).toContain("md:h-11"); // computers
  });
});
