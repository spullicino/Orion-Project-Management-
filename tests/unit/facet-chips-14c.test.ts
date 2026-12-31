import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plainClick } from "@/lib/list-url";

const src = (p: string) => readFileSync(p, "utf8");
const chips = src("src/components/work/facet-chips.tsx");

const click = (o: Partial<Parameters<typeof plainClick>[0]> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...o });

describe("14C · filter pills navigate on click, tap and Enter", () => {
  it("the component uses the shared rule", () => {
    expect(chips).toContain("if (!plainClick(e)) return;");
  });
  it("a plain click / tap / Enter is handled; new-tab and other buttons are left to the browser", () => {
    expect(plainClick(click())).toBe(true);
    for (const o of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) expect(plainClick(click(o)), JSON.stringify(o)).toBe(false);
  });
  it("one handler: the choice lights up at once, the router goes, and the browser loads it if the router doesn't", () => {
    expect(chips).toContain("onClick={(e) => go(e, i)}");
    expect(chips).toContain("router.push(i.href, { scroll: false });");
    expect(chips).toContain("choose(i.key);");
    expect(chips).toContain("if (here() !== t) window.location.assign(t);");
    expect(chips).toContain("aria-busy={pending || undefined}");
    expect(chips).toContain("touch-manipulation");
  });
  it("every facet row (Inbox, Notifications, My Work, Needs attention) uses it, keeping hrefs and counts", () => {
    expect(src("src/components/work/queue-parts.tsx")).toContain("return <FacetChips label={label} items={items} current={current} />;");
    expect(chips).toContain("href={i.href}");
    expect(chips).toContain("data-count={i.count}");
    expect(chips).toContain('aria-current={on ? "page" : undefined}');
  });
});
