import {
  ArrowRight,
  Building2,
  CalendarRange,
  Camera,
  CheckCircle2,
  Clock,
  Database,
  Headphones,
  HardHat,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Package,
  ShieldCheck,
  Smartphone,
  UserCog,
  Users,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import { LoginForm } from "@/components/auth/forms";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { Logo } from "@/components/brand/logo";
import { MobileMenu } from "./mobile-menu";
import { DailyUpdatePreview, PunchPreview, SchedulePreview, TicketPreview, TodayPreview } from "./previews";

/**
 * Signed-out home page (Prompt 18): what Orion Projects does, with sign-in right in the hero.
 * Everything here is real app behaviour; the screens are sample data.
 */

const wrap = "mx-auto w-full max-w-6xl px-4 sm:px-6";
const btn = "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const btnPrimary = `${btn} bg-primary text-primary-foreground shadow-sm hover:bg-primary/90`;
const btnOutline = `${btn} border bg-card hover:bg-accent`;
const NAV = [
  ["Features", "#features"],
  ["Roles", "#roles"],
  ["Your day", "#day"],
  ["Security", "#security"],
] as const;

export const LANDING_FEATURES = [
  { icon: LayoutDashboard, title: "Projects & tasks", body: "Every project in one place: tasks on a board or list, a timeline, files, comments and due dates — so everyone knows what's next." },
  { icon: CalendarRange, title: "Schedule & dispatch", body: "Plan who is where, day by day and week by week. Technicians see their jobs on Today the moment they're assigned." },
  { icon: Headphones, title: "Aftersales tickets & visits", body: "Log a call, book a visit, take before and after photos and get it signed off on site — with internal notes kept internal." },
  { icon: Camera, title: "Daily Updates, photos & markup", body: "Post what was done today with photos. Circle the problem, add an arrow and a label — the original photo is always kept." },
  { icon: Package, title: "Materials", body: "Request materials from site, follow approval and ordering, and keep the delivery notes with the request." },
  { icon: Clock, title: "Time, attendance & leave", body: "Punch in and out on the phone, check timesheets and request leave — managers see the team at a glance." },
  { icon: Inbox, title: "Inbox & chats", body: "Mentions, assignments and approvals land in one inbox, with team and project chats for the quick questions." },
  { icon: Users, title: "Client portal", body: "Customers raise requests, follow their tickets and reply — they only ever see their own tickets, never internal notes." },
] as const;

export const LANDING_ROLES = [
  { icon: HardHat, title: "Technician", points: ["Today's jobs and visits on your phone", "Punch in and out where you work", "Daily Update with photos and markup", "Keeps working with poor signal"] },
  { icon: Building2, title: "Manager", points: ["Plan the schedule and assign crews", "Follow every project and ticket", "Approve materials and leave", "Read the day's updates in one feed"] },
  { icon: UserCog, title: "Admin", points: ["Approve new accounts and set roles", "Decide who sees what", "Attendance, reports and settings", "One place for the whole team"] },
  { icon: Users, title: "Client", points: ["Raise a request in the customer portal", "See where your ticket stands", "Reply and add photos", "Only your own tickets — nothing else"] },
] as const;

const DAY = [
  { step: "Start", title: "Punch in and open Today", body: "Your jobs, visits and deliveries for the day, in order." },
  { step: "On site", title: "Work the tasks and tickets", body: "Tick off steps, add photos, mark them up, chat with the office." },
  { step: "End of day", title: "Post the Daily Update", body: "What was done, photos, materials and hours — even with no signal." },
  { step: "Office", title: "Review and plan tomorrow", body: "Read the updates, approve materials, adjust the schedule." },
  { step: "Client", title: "Keep the customer informed", body: "Ticket progress and replies in the customer portal." },
] as const;

const SECURITY = [
  { icon: ShieldCheck, title: "Role-based access", body: "Technicians, managers and admins each see what their role allows — nothing more." },
  { icon: Database, title: "Checked by the database", body: "Permissions are enforced on the server for every read and write, not just hidden on screen." },
  { icon: WifiOff, title: "Works with poor signal", body: "Punches, Daily Updates, photos and material requests wait on the phone and send once you're back online — never twice." },
  { icon: Smartphone, title: "An app on your phone", body: "Add it to your Home Screen. Stay signed in on your own device; signing out clears saved pages." },
] as const;

function SectionHead({ id, kicker, title, body }: { id: string; kicker: string; title: string; body?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">{kicker}</p>
      <h2 id={id} className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
        {title}
      </h2>
      {body && <p className="mt-3 text-lg text-muted-foreground">{body}</p>}
    </div>
  );
}

function SignInCard() {
  return (
    <section id="sign-in" aria-labelledby="sign-in-title" className="scroll-mt-24 rounded-2xl border bg-card p-5 shadow-[0_20px_50px_-20px_rgba(30,58,138,0.35)] sm:p-7" data-landing-signin>
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <KeyRound className="size-5" aria-hidden />
        </span>
        <div>
          <h2 id="sign-in-title" className="text-2xl font-bold tracking-tight">
            Welcome back
          </h2>
          <p className="text-muted-foreground">Sign in to Orion Projects.</p>
        </div>
      </div>
      <div className="mt-5 grid gap-5">
        <GoogleButton next="/home" />
        <OrDivider />
        <LoginForm next="/home" />
      </div>
      <div className="mt-5 grid gap-0 border-t pt-3 text-center text-sm text-muted-foreground">
        <p>
          New here?{" "}
          <Link href="/signup" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
            Create an account
          </Link>
        </p>
        <p>
          A customer?{" "}
          <Link href="/portal" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
            Open the customer portal
          </Link>
        </p>
      </div>
    </section>
  );
}

export function Landing() {
  const year = new Date().getFullYear();
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a href="#main" className="sr-only min-h-11 focus:not-sr-only focus:inline-flex focus:items-center focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-3 focus:shadow">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70" data-landing-header>
        <div className={`${wrap} flex h-16 items-center gap-4 sm:h-[72px]`}>
          <Link href="/" aria-label="Orion Projects home" className="inline-flex min-h-11 shrink-0 items-center">
            <Logo className="[&_img]:h-8 sm:[&_img]:h-9" />
          </Link>
          <nav aria-label="Page sections" className="ml-6 hidden items-center gap-1 md:flex">
            {NAV.map(([label, href]) => (
              <a key={href} href={href} className="inline-flex h-11 items-center rounded-lg px-3 text-sm font-medium text-foreground/80 hover:bg-accent hover:text-foreground">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <a href="#sign-in" className={`${btnPrimary} px-4 text-sm max-sm:border max-sm:border-primary max-sm:bg-card max-sm:text-primary max-sm:shadow-none`} data-header-signin>
              Sign in <ArrowRight className="size-4 max-sm:hidden" aria-hidden />
            </a>
            <MobileMenu links={NAV} />
          </div>
        </div>
      </header>

      <main id="main">
        {/* Hero */}
        <section aria-labelledby="hero-title" className="relative overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_30rem_at_85%_0%,color-mix(in_oklab,var(--primary)_14%,transparent),transparent_70%),radial-gradient(40rem_24rem_at_0%_20%,color-mix(in_oklab,var(--brand-cyan)_10%,transparent),transparent_70%)]" />
          {/* Phones: headline → sign-in → buttons. Computers: headline and buttons left, sign-in right. */}
          <div className={`${wrap} relative grid gap-x-12 gap-y-8 pb-12 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,1fr)_26rem] lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-y-0 lg:pb-16 lg:pt-16`}>
            <div className="lg:col-start-1 lg:row-start-2">
              <p className="inline-flex items-center gap-2 rounded-full border bg-card/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden /> Orion Group · Building services
              </p>
              <h1 id="hero-title" className="mt-5 text-[2.5rem] font-extrabold leading-[1.05] tracking-tight text-[color-mix(in_oklab,var(--foreground)_92%,var(--primary))] sm:text-6xl lg:text-[3.75rem] xl:text-[4.25rem]">
                Every project, crew and client. <span className="block text-primary">One clear day.</span>
              </h1>
              <p className="mt-5 max-w-xl text-lg text-muted-foreground sm:text-xl">
                Plan work, dispatch crews, track tickets and materials, share photos and log time — from site to office, in one app.
              </p>
            </div>
            <div className="lg:col-start-2 lg:row-span-4 lg:row-start-1">
              <SignInCard />
            </div>
            <div className="lg:col-start-1 lg:row-start-3 lg:pt-8">
              <div className="flex flex-wrap gap-3">
                <a href="#sign-in" className={`${btnPrimary} h-12 px-6 max-lg:hidden`} data-hero-signin>
                  Sign in <ArrowRight className="size-4" aria-hidden />
                </a>
                <a href="#features" className={`${btnOutline} h-12 px-6`}>
                  Explore features <ArrowRight className="size-4" aria-hidden />
                </a>
              </div>
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                {[
                  [HardHat, "Built for site and office"],
                  [Smartphone, "Works on your phone"],
                  [WifiOff, "Keeps going with poor signal"],
                ].map(([Icon, t]) => {
                  const I = Icon as typeof HardHat;
                  return (
                    <li key={t as string} className="flex items-center gap-2">
                      <I className="size-4 text-primary" aria-hidden /> {t as string}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </section>

        {/* Product preview */}
        <section aria-labelledby="preview-title" className="pb-16 sm:pb-20">
          <div className={wrap}>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Inside the app</p>
                <h2 id="preview-title" className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                  Your day at a glance.
                </h2>
              </div>
              <p className="text-sm text-muted-foreground">Example screens with sample data.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <TodayPreview />
              <SchedulePreview className="lg:col-span-2" />
              <TicketPreview />
              <DailyUpdatePreview />
              <PunchPreview className="md:col-span-2 lg:col-span-1" />
            </div>
          </div>
        </section>

        {/* Features */}
        <section aria-labelledby="features-title" id="features" className="scroll-mt-20 border-y bg-card/60 py-16 sm:py-20">
          <div className={wrap}>
            <SectionHead id="features-title" kicker="Features" title="Everything in one place." body="One sign-in for office and site — no more scattered chats, paper sheets and spreadsheets." />
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {LANDING_FEATURES.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex gap-4 rounded-2xl border bg-card p-5 shadow-sm sm:block" data-landing-feature={title}>
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="font-semibold sm:mt-4">{title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Roles */}
        <section aria-labelledby="roles-title" id="roles" className="scroll-mt-20 py-16 sm:py-20">
          <div className={wrap}>
            <SectionHead id="roles-title" kicker="For every role" title="The right view for everyone." body="Each person sees what they need for their job — and the office sees the whole picture." />
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {LANDING_ROLES.map(({ icon: Icon, title, points }) => (
                <li key={title} className="rounded-2xl border bg-card p-5 shadow-sm" data-landing-role={title}>
                  <div className="flex items-center gap-3">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <h3 className="text-lg font-semibold">{title}</h3>
                  </div>
                  <ul className="mt-4 grid gap-2 text-sm">
                    {points.map((pt) => (
                      <li key={pt} className="flex gap-2">
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {pt}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Day flow */}
        <section aria-labelledby="day-title" id="day" className="scroll-mt-20 border-y bg-card/60 py-16 sm:py-20">
          <div className={wrap}>
            <SectionHead id="day-title" kicker="A day with Orion" title="From first punch to final update." />
            <ol className="mt-10 grid gap-4 md:grid-cols-5">
              {DAY.map(({ step, title, body }, i) => (
                <li key={step} className="relative rounded-2xl border bg-card p-5 shadow-sm">
                  <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
                    <span className="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">{i + 1}</span>
                    {step}
                  </span>
                  <h3 className="mt-3 font-semibold">{title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Security */}
        <section aria-labelledby="security-title" id="security" className="scroll-mt-20 py-16 sm:py-20">
          <div className={wrap}>
            <SectionHead id="security-title" kicker="Security & offline" title="Safe on site, private by design." />
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {SECURITY.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex gap-4 rounded-2xl border bg-card p-5 shadow-sm lg:flex-col">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="font-semibold">{title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Final call to action */}
        <section aria-labelledby="cta-title" className="pb-16 sm:pb-20">
          <div className={wrap}>
            <div className="relative overflow-hidden rounded-3xl bg-[#0f2a5c] px-6 py-12 text-center text-white sm:px-12">
              <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(40rem_20rem_at_80%_0%,rgba(2,181,239,0.35),transparent_70%)]" />
              <h2 id="cta-title" className="relative text-3xl font-bold tracking-tight sm:text-4xl">
                Ready for today?
              </h2>
              <p className="relative mx-auto mt-3 max-w-xl text-lg text-white/85">Sign in to see your jobs, your team and your projects.</p>
              <div className="relative mt-7 flex flex-wrap justify-center gap-3">
                <a href="#sign-in" className={`${btn} h-12 bg-white px-6 text-[#0f2a5c] hover:bg-white/90 focus-visible:ring-white focus-visible:ring-offset-[#0f2a5c]`}>
                  Sign in <ArrowRight className="size-4" aria-hidden />
                </a>
                <Link href="/forgot-password" className={`${btn} h-12 border border-white/40 px-6 text-white hover:bg-white/10 focus-visible:ring-white focus-visible:ring-offset-[#0f2a5c]`}>
                  Forgot password?
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t bg-card/60">
        <div className={`${wrap} flex flex-col gap-6 py-10 md:flex-row md:items-center md:justify-between`}>
          <div>
            <Logo />
            <p className="mt-3 text-sm text-muted-foreground">Orion Projects — the project app of Orion Group.</p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-1 text-sm">
            {[...NAV, ["Customer portal", "/portal"], ["Sign in", "#sign-in"]].map(([label, href]) =>
              href.startsWith("/") ? (
                <Link key={href} href={href} className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-muted-foreground hover:text-foreground">
                  {label}
                </Link>
              ) : (
                <a key={href} href={href} className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-muted-foreground hover:text-foreground">
                  {label}
                </a>
              ),
            )}
          </nav>
        </div>
        <div className="border-t">
          <p className={`${wrap} py-5 text-sm text-muted-foreground`}>© {year} Orion Group. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
