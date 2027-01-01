import { CalendarDays, Camera, Check, Clock, Headphones, Highlighter, Lock, MapPin, Users } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Sample screens for the landing page. Example data only — no real projects, people, clients,
 * places or dates — drawn with HTML/SVG so the page stays light and fast.
 */

function Preview({ title, icon: Icon, tag, className, children }: { title: string; icon: typeof Clock; tag?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <figure className={cn("flex flex-col overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-[0_10px_30px_-12px_rgba(30,58,138,0.25)]", className)} data-landing-preview={title}>
      <figcaption className="flex items-center gap-2.5 border-b px-4 py-3">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="font-semibold">{title}</span>
        <span className="sr-only"> — example screen with sample data</span>
        {tag && <span className="ml-auto">{tag}</span>}
      </figcaption>
      <div className="flex flex-1 flex-col p-4">{children}</div>
    </figure>
  );
}

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const CHIP = {
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  amber: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  grey: "bg-muted text-muted-foreground",
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  violet: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
};

export function TodayPreview({ className }: { className?: string }) {
  const rows: [string, string, string, keyof typeof CHIP, string][] = [
    ["Office fit-out — MEP first fix", "Crew A · 08:00–16:00", "On site", "blue", "bg-blue-600"],
    ["Aftersales visit — leaking sink", "Ticket · 10:30", "In progress", "amber", "bg-amber-500"],
    ["Materials delivery — cable tray", "Delivery · 13:00", "Delivered", "green", "bg-emerald-600"],
    ["Daily Update", "Due at end of day", "Pending", "grey", "bg-slate-400"],
  ];
  return (
    <Preview title="Today" icon={CalendarDays} className={className} tag={<span className={cn(chip, CHIP.blue)}>Sample</span>}>
      <ul className="grid gap-2">
        {rows.map(([t, m, s, c, dot]) => (
          <li key={t} className="flex items-center gap-3 rounded-xl border px-3 py-2.5">
            <span className={cn("size-2.5 shrink-0 rounded-full", dot)} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{t}</span>
              <span className="block text-xs text-muted-foreground">{m}</span>
            </span>
            <span className={cn(chip, CHIP[c])}>{s}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex items-center gap-3 pt-4 text-xs text-muted-foreground">
        3 of 4 on track
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <span className="block h-full w-3/4 rounded-full bg-primary" />
        </span>
      </div>
    </Preview>
  );
}

export function SchedulePreview({ className }: { className?: string }) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  // [crew, label, start col (0-4), span, colour]
  const bars: [string, string, number, number, string][] = [
    ["Crew A", "Office fit-out", 0, 3, "bg-blue-700 text-white dark:bg-blue-600"],
    ["Crew A", "Testing", 3, 2, "bg-blue-200 text-blue-900 dark:bg-blue-900 dark:text-blue-100"],
    ["Crew B", "Visits", 0, 2, "bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-100"],
    ["Crew B", "Snagging", 2, 3, "bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-slate-100"],
    ["Crew C", "Delivery", 1, 2, "bg-violet-200 text-violet-950 dark:bg-violet-900 dark:text-violet-100"],
    ["Crew C", "Service", 3, 1, "bg-emerald-200 text-emerald-950 dark:bg-emerald-900 dark:text-emerald-100"],
  ];
  return (
    <Preview title="Schedule" icon={CalendarDays} className={className} tag={<span className={cn(chip, CHIP.grey)}>This week</span>}>
      <div className="grid grid-cols-[4.25rem_repeat(5,minmax(0,1fr))] gap-y-2 text-xs">
        <span />
        {days.map((d, i) => (
          <span key={d} className={cn("pb-1 text-center font-medium text-muted-foreground", i === 2 && "text-primary")}>
            {d}
          </span>
        ))}
        {["Crew A", "Crew B", "Crew C"].map((crew) => (
          <div key={crew} className="contents">
            <span className="flex h-9 items-center font-medium">{crew}</span>
            <div className="relative col-span-5 grid h-9 grid-cols-5 gap-1 rounded-lg bg-muted/60 p-1">
              {bars
                .filter((b) => b[0] === crew)
                .map(([, label, start, span, colour]) => (
                  <span key={label} className={cn("flex items-center truncate rounded-md px-2 font-medium", colour)} style={{ gridColumn: `${start + 1} / span ${span}` }}>
                    {label}
                  </span>
                ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-auto flex items-center gap-2 pt-4 text-xs text-muted-foreground">
        <Users className="size-4" aria-hidden /> 3 crews · 6 jobs this week
      </p>
    </Preview>
  );
}

export function TicketPreview({ className }: { className?: string }) {
  const steps: [string, boolean][] = [
    ["Diagnose and isolate", true],
    ["Replace cartridge", false],
    ["Test and photo proof", false],
  ];
  return (
    <Preview title="Ticket" icon={Headphones} className={className} tag={<span className={cn(chip, CHIP.blue)}>OGT-1021</span>}>
      <p className="font-semibold">Leaking kitchen sink</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className={cn(chip, CHIP.amber)}>In progress</span>
        <span className={cn(chip, CHIP.red)}>High</span>
        <span className={cn(chip, CHIP.grey)}>Visit today</span>
      </div>
      <ul className="mt-3 grid gap-1.5 text-sm">
        {steps.map(([s, done]) => (
          <li key={s} className="flex items-center gap-2">
            <span className={cn("flex size-5 items-center justify-center rounded-md border", done && "border-primary bg-primary text-primary-foreground")} aria-hidden>
              {done && <Check className="size-3.5" />}
            </span>
            {s}
            <span className="sr-only">{done ? " (done)" : " (to do)"}</span>
          </li>
        ))}
      </ul>
      <p className="mt-auto flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:bg-amber-950/50 dark:text-amber-100">
        <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Internal note — the customer never sees this.
      </p>
    </Preview>
  );
}

/** A simple drawing of a ceiling photo with a marked-up circle, arrow and label. */
function SitePhoto() {
  return (
    <svg viewBox="0 0 320 180" className="block h-auto w-full" role="img" aria-label="Sample site photo of a ceiling, marked up with a red circle, an arrow and the label “Check joint”">
      <defs>
        <linearGradient id="lp-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cbd5e1" />
          <stop offset="1" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id="lp-ceil" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e2e8f0" />
          <stop offset="1" stopColor="#cbd5e1" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill="url(#lp-wall)" />
      <polygon points="0,0 320,0 250,60 70,60" fill="url(#lp-ceil)" />
      <polygon points="70,60 250,60 250,150 70,150" fill="#d6dde6" />
      <polygon points="0,180 70,150 250,150 320,180" fill="#8391a5" />
      {/* ceiling grid and ducts */}
      {[100, 130, 160, 190, 220].map((x) => (
        <line key={x} x1={x} y1="60" x2={x + (x - 160) * 1.3} y2="0" stroke="#aab6c6" strokeWidth="1.5" />
      ))}
      <rect x="95" y="22" width="130" height="10" rx="3" fill="#7c8aa0" />
      <rect x="108" y="36" width="104" height="7" rx="3" fill="#9aa7b9" />
      <rect x="150" y="80" width="40" height="60" fill="#eef2f7" stroke="#b6c1cf" />
      <rect x="205" y="96" width="30" height="16" rx="2" fill="#f8fafc" stroke="#b6c1cf" />
      {/* markup */}
      <ellipse cx="160" cy="27" rx="30" ry="14" fill="none" stroke="#111" strokeWidth="6" opacity=".55" />
      <ellipse cx="160" cy="27" rx="30" ry="14" fill="none" stroke="#ef2b2b" strokeWidth="4" />
      <path d="M252 86 L196 40" stroke="#111" strokeWidth="7" strokeLinecap="round" opacity=".5" />
      <path d="M252 86 L196 40 M196 40 l4 16 M196 40 l16 3" stroke="#facc15" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <text x="226" y="104" fontFamily="system-ui, sans-serif" fontSize="15" fontWeight="800" fill="#ef2b2b" stroke="#fff" strokeWidth="3" paintOrder="stroke">
        Check joint
      </text>
    </svg>
  );
}

export function DailyUpdatePreview({ className }: { className?: string }) {
  return (
    <Preview title="Daily Update" icon={Camera} className={className} tag={<span className={cn(chip, CHIP.green)}>Posted</span>}>
      <div className="relative overflow-hidden rounded-xl">
        <SitePhoto />
        <span className={cn(chip, "absolute left-2 top-2 gap-1 bg-amber-400 font-semibold text-black")}>
          <Highlighter className="size-3" aria-hidden /> Marked
        </span>
      </div>
      <p className="mt-3 text-sm font-medium">Level 2 ceiling — first fix complete.</p>
      <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
        Progress 68%
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <span className="block h-full w-[68%] rounded-full bg-primary" />
        </span>
      </div>
      <p className="mt-auto pt-3 text-xs text-muted-foreground">2 photos · materials used · hours logged</p>
    </Preview>
  );
}

export function PunchPreview({ className }: { className?: string }) {
  return (
    <Preview title="Punch in" icon={Clock} className={className} tag={<span className={cn(chip, CHIP.green)}>On site</span>}>
      <div className="mb-4 flex items-center gap-4">
        <span className="flex size-14 items-center justify-center rounded-full bg-emerald-600 text-white">
          <Clock className="size-7" aria-hidden />
        </span>
        <span>
          <span className="block text-3xl font-bold tabular-nums tracking-tight">07:42</span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="size-3.5" aria-hidden /> At a work location
          </span>
        </span>
      </div>
      <dl className="mb-4 grid gap-1.5 text-sm">
        {[
          ["Job", "Office fit-out"],
          ["Break", "30 min"],
          ["Today so far", "3 h 18 min"],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b pb-1.5 last:border-0">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-auto flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-50 text-sm font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
        <Check className="size-4" aria-hidden /> Punched in
      </p>
    </Preview>
  );
}
