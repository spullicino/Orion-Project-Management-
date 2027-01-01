import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const page = src("src/app/page.tsx");
const landing = src("src/components/landing/landing.tsx");
const previews = src("src/components/landing/previews.tsx");
const all = landing + previews + src("src/components/landing/mobile-menu.tsx");

describe("Prompt 18 — front page and sign-in", () => {
  it("signed out: the front page; signed in (or a saved sign-in the server can't check): straight to Today", () => {
    expect(page).toMatch(/if \(state\?\.userId\) redirect\("\/home"\)/);
    expect(page).toMatch(/sb-\.\+-auth-token[\s\S]{0,80}redirect\("\/home"\)/);
    expect(page).toMatch(/return <Landing \/>/);
  });
  it("auth is unchanged: the proxy already lets \"/\" through, and the card reuses the real forms", () => {
    expect(src("src/lib/supabase/proxy.ts")).toMatch(/!isPublicPath\(pathname\) && pathname !== "\/"/);
    expect(landing).toMatch(/<LoginForm next="\/home" \/>/);
    expect(landing).toMatch(/<GoogleButton next="\/home" \/>/);
    expect(src("src/app/(auth)/login/page.tsx")).toMatch(/<LoginForm next=\{next\} defaultEmail=\{email\} \/>/); // deep links unchanged
  });
  it("hero: the approved headline, subline, Sign in and Explore features", () => {
    expect(landing).toMatch(/Every project, crew and client\. <span className="block text-primary">One clear day\.<\/span>/);
    expect(landing).toMatch(/Plan work, dispatch crews, track tickets and materials, share photos and log time — from site to office/);
    expect(landing).toMatch(/data-hero-signin/);
    expect(landing).toMatch(/Explore features/);
    expect(landing).toMatch(/id="sign-in"/);
    expect(landing).toMatch(/data-header-signin/);
  });
  it("phones: headline, then sign-in, then the buttons; computers: sign-in on the right", () => {
    const hero = landing.slice(landing.indexOf('id="hero-title"'), landing.indexOf("Product preview"));
    expect(hero.indexOf("<SignInCard />")).toBeLessThan(hero.indexOf("Explore features"));
    expect(hero).toMatch(/lg:col-start-2 lg:row-span-4/);
  });
  it("five sample screens, marked as sample data", () => {
    for (const t of ["Today", "Schedule", "Ticket", "Daily Update", "Punch in"]) expect(previews).toContain(`title="${t}"`);
    expect(landing).toMatch(/Example screens with sample data/);
    expect(previews).toMatch(/example screen with sample data/);
  });
  it("features, roles, day flow, security and the final Sign in", () => {
    for (const t of ["Projects & tasks", "Schedule & dispatch", "Aftersales tickets & visits", "Daily Updates, photos & markup", "Materials", "Time, attendance & leave", "Inbox & chats", "Client portal"])
      expect(landing).toContain(`title: "${t}"`);
    for (const r of ["Technician", "Manager", "Admin", "Client"]) expect(landing).toContain(`title: "${r}"`);
    expect(landing).toMatch(/id="day"/);
    expect(landing).toMatch(/id="security"/);
    expect(landing).toMatch(/Ready for today\?/);
    expect(landing).toMatch(/© \{year\} Orion Group/);
  });
  it("nothing invented: no places, domains, emails, people, pricing, testimonials or marketing sign-up", () => {
    expect(all).not.toMatch(/Sliema|Mosta|Valletta|Mdina|Birkirkara|Naxxar|Mellie|Gozo|Malta-based/i);
    expect(all).not.toMatch(/\.com|\.mt\b|@[a-z]/i);
    expect(all).not.toMatch(/pricing|price|€|free trial|testimonial|get started free|\d+\+? (customers|companies)/i);
    expect(all).not.toMatch(/\b(Mon|Tue|Wed|Thu|Fri) \d{1,2}\b|\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/);
  });
  it("44px controls", () => {
    const links = [...landing.matchAll(/<(a|Link) [^>]*className=\{?[`"]([^`"]+)/g)].map((m) => m[2]);
    expect(links.length).toBeGreaterThan(8);
    for (const c of links) expect(c).toMatch(/h-11|h-12|min-h-11|\$\{btn/);
  });
  it("SEO: title, description, Open Graph, Twitter, canonical, social image, favicon", () => {
    expect(page).toMatch(/openGraph:/);
    expect(page).toMatch(/card: "summary_large_image"/);
    expect(page).toMatch(/canonical: "\/"/);
    expect(page).toMatch(/robots: \{ index: true/);
    expect(existsSync("src/app/opengraph-image.jpg")).toBe(true);
    expect(src("src/app/opengraph-image.alt.txt")).toMatch(/One clear day/);
    expect(existsSync("src/app/favicon.ico")).toBe(true);
  });
  it("offline: a signed-out visit to \"/\" clears saved private pages, like /login", () => {
    expect(src("public/sw.js")).toMatch(/finalPath === "\/login" \|\| finalPath === "\/pending" \|\| finalPath === "\/"/);
  });
  it("What's new and Help", () => {
    expect(WHATS_NEW.some((e) => e.id === "2027-01-25-front-page")).toBe(true);
    expect(src("src/lib/help.ts")).toMatch(/The front page shows what Orion Projects does/);
  });
});
