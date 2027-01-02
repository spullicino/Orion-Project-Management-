"use client";

import { ArrowRight, BellRing, Building2, ChartNoAxesColumn, CircleHelp, CornerDownLeft, FileText, FolderKanban, Loader2, MapPin, Package, Search, SquareCheckBig, Ticket, UserRound, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hasRole } from "@/lib/auth/roles";
import { isOpenTask } from "@/lib/board";
import { KIND_LABEL, assignedTaskHits, assignedTicketHits, generalTaskHits, nextIndex, paletteSections, type PaletteItem } from "@/lib/palette";
import { RECENT_KEY, addRecent, codeVariants, helpHits, projectCodeHits, rankExactRef, readRecent, type SearchHit, type SearchKind, tidyHit } from "@/lib/search";
import { OPEN_TICKET_STATUSES } from "@/lib/status";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/types/database";
import type { MyTask } from "@/types/board";
import type { GeneralTask } from "@/types/general-tasks";
import { createActions, MY_TASKS_ITEM, PROFILE_ITEM, sidebarGroups } from "./nav-items";

/** Not in the menu (it's reached from the cloud, Profile or the offline bar), so Search lists it too (Prompt 20B). */
const SYNC_DESTINATION = { href: "/sync", label: "Sync Centre", description: "What's saved on this device and waiting to send — offline sync" };
/** Also reached from Profile and each form's "Use template" (Prompt 21). */
const TEMPLATES_DESTINATION = { href: "/templates", label: "Templates", description: "Reusable projects, tasks, tickets, daily updates and material requests" };

const OPEN_EVENT = "orion:search";
/** Opens the search from anywhere (the 🔍 buttons). */
export const openSearch = () => window.dispatchEvent(new Event(OPEN_EVENT));

const ICONS: Record<SearchKind, typeof Search> = {
  ticket: Ticket,
  customer: Building2,
  site: MapPin,
  contact: UserRound,
  project: FolderKanban,
  task: SquareCheckBig,
  material: Package,
  opportunity: ChartNoAxesColumn,
  quote: FileText,
  tender: FileText,
  follow_up: BellRing,
  help: CircleHelp,
};

/** The 🔍 in the phone top bar, or "Search" in the menu on a computer. */
export function SearchButton({ withLabel = false }: { withLabel?: boolean }) {
  return withLabel ? (
    <button
      type="button"
      onClick={openSearch}
      className="flex h-11 w-full items-center gap-3 rounded-lg border bg-background px-3 text-sm text-muted-foreground hover:text-foreground"
    >
      <Search className="size-4" aria-hidden />
      <span className="flex-1 text-left">Search</span>
      <kbd className="whitespace-nowrap rounded border px-1.5 text-xs">Ctrl K</kbd>
    </button>
  ) : (
    <button type="button" onClick={openSearch} aria-label="Search" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground">
      <Search className="size-5" aria-hidden />
    </button>
  );
}

type Help = Parameters<typeof helpHits>[0];

/**
 * Ctrl K / ⌘K (or the Search button): create something, go somewhere, see
 * your assigned work and recent items, and search everything (database update 0071).
 */
export function SearchDialog({ role, userId, aftersales = false, attendance = false, crm = false, crmManager = false, tenderCreate = false }: { role: AppRole; userId?: string; aftersales?: boolean; attendance?: boolean; crm?: boolean; crmManager?: boolean; tenderCreate?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  // The text the shown results are for: "Nothing found" only once that search has answered.
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [recent, setRecent] = useState<SearchHit[]>([]);
  const [assigned, setAssigned] = useState<SearchHit[]>([]);
  const [assignedState, setAssignedState] = useState<"loading" | "ready" | "error">("loading");
  const [assignedTotal, setAssignedTotal] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [help, setHelp] = useState<Help | null>(null);
  const seq = useRef(0);
  const loadedAt = useRef(0);

  const access = useMemo(() => ({ role, aftersales, attendance, crm, crmManager, tenderCreate }), [role, aftersales, attendance, crm, crmManager, tenderCreate]);
  const actions = useMemo(() => createActions(access, { pathname, desktop: true }), [access, pathname]);
  // Every place in the menu, plus Profile (the name card at the bottom of the menu).
  // My Tasks has no sidebar row (My Work replaced it there) but stays a place you can go to.
  const navItems = useMemo(() => [...sidebarGroups(access).flatMap((g) => g.items), MY_TASKS_ITEM, PROFILE_ITEM], [access]);

  // Your open tasks and tickets: the same light queries My Tasks uses, at most once a minute.
  const loadAssigned = useCallback(async () => {
    if (!userId) return setAssignedState("ready");
    if (Date.now() - loadedAt.current < 60_000) return;
    loadedAt.current = Date.now();
    const supabase = createClient();
    let failed = false;
    // The same open items as My Tasks → Assigned to me: project tasks, general tasks given to me and
    // my open tickets. The total is shown, so the short list here never looks like all of it.
    const [tasks, general, tickets] = await Promise.all([
      supabase.rpc("get_my_tasks").then(({ data, error }) => {
        if (error) failed = true;
        const open = ((data ?? []) as unknown as MyTask[]).filter(isOpenTask);
        return { hits: assignedTaskHits(open, 4), count: open.length };
      }),
      supabase.rpc("get_general_tasks", { p_all: false }).then(({ data, error }) => {
        // Before database update 0026 there are no general tasks (My Tasks shows none either).
        const open = error ? [] : ((data ?? []) as unknown as GeneralTask[]).filter((t) => !t.completed_at && t.assignees.some((a) => a.id === userId));
        return { hits: generalTaskHits(open, 2), count: open.length };
      }),
      aftersales
        ? supabase
            .from("as_tickets")
            .select("id, number, subject, status", { count: "exact" })
            .eq("assigned_to", userId)
            .in("status", OPEN_TICKET_STATUSES)
            .order("updated_at", { ascending: false })
            .limit(3)
            .then(({ data, count, error }) => {
              if (error) failed = true;
              return { hits: assignedTicketHits((data ?? []) as Parameters<typeof assignedTicketHits>[0]), count: Math.max(count ?? 0, data?.length ?? 0) };
            })
        : Promise.resolve({ hits: [] as SearchHit[], count: 0 }),
    ]).catch(() => {
      failed = true;
      const none = { hits: [] as SearchHit[], count: 0 };
      return [none, none, none];
    });
    setAssigned([...tickets.hits, ...tasks.hits, ...general.hits]);
    setAssignedTotal(failed ? null : tasks.count + general.count + tickets.count);
    setAssignedState(failed && !tickets.hits.length && !tasks.hits.length ? "error" : "ready");
    if (failed) loadedAt.current = 0; // try again next time
  }, [userId, aftersales]);

  const show = useCallback(() => {
    // Each time it opens: a fresh, empty search (not what was typed last time).
    setQ("");
    setRecent(readRecent(localStorage.getItem(RECENT_KEY)).map(tidyHit));
    setActive(0);
    setOpen(true);
    void loadAssigned();
    // Help is big: only loaded when the search is first opened.
    import("@/lib/help").then((m) => setHelp((h) => h ?? m.HELP_TOPICS));
  }, [loadAssigned]);

  // Open with the 🔍 buttons, Ctrl+K / ⌘K, or "/" (when not typing somewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener(OPEN_EVENT, show);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_EVENT, show);
      window.removeEventListener("keydown", onKey);
    };
  }, [show]);

  const text = q.trim();
  const tooShort = text.length < 2 && !/^\d+$/.test(text);

  // Ask the database 200 ms after the last key.
  useEffect(() => {
    if (tooShort) return;
    const mine = ++seq.current;
    const timer = setTimeout(async () => {
      setBusy(true);
      const supabase = createClient();
      const variants = codeVariants(text);
      const [{ data, error }, byCode, followUps, quotes] = await Promise.all([
        supabase.rpc("search_all", { p_q: text, p_limit: 6 }),
        // 24E: open follow-ups by subject (CRM; the database shows only those the person may read).
        crm && text.length >= 3
          ? supabase
              .from("crm_activities")
              .select("id, subject, due_at, customer_id, as_customers(name)")
              .eq("kind", "follow_up")
              .is("done_at", null)
              .ilike("subject", `%${text.replace(/[%_,()]/g, " ")}%`)
              .order("due_at")
              .limit(5)
              .then((r) =>
                (r.data ?? []).map(
                  (f): SearchHit => ({ kind: "follow_up", id: f.id, title: f.subject, subtitle: (f.as_customers as unknown as { name: string } | null)?.name ?? null, link: `/clients/${f.customer_id}#a-${f.id}`, score: 0.8 }),
                ),
              )
          : Promise.resolve([] as SearchHit[]),
        // A project code written another way ("VAL 001" for VAL-001): look up the project by code or name too.
        variants.length
          ? supabase
              .from("projects")
              .select("id, code, name, status")
              .eq("is_template", false)
              .or(variants.flatMap((v) => [`code.ilike.*${v}*`, `name.ilike.*${v}*`]).join(","))
              .limit(4)
              .then((r) => (r.data ?? []) as Parameters<typeof projectCodeHits>[0])
          : Promise.resolve([]),
        // 25A: quotes (database update 0080; before it the function isn't there and nothing is added). No prices.
        crm ? supabase.rpc("search_quotes", { p_q: text, p_limit: 6 }).then((r) => (r.error ? [] : ((r.data ?? []) as SearchHit[]))) : Promise.resolve([] as SearchHit[]),
      ]);
      if (mine !== seq.current) return;
      setBusy(false);
      setMissing(!!error && /search_all/.test(error.message));
      const found = error ? [] : ((data ?? []) as SearchHit[]).map(tidyHit);
      setHits(rankExactRef([...found, ...projectCodeHits(byCode as unknown as Parameters<typeof projectCodeHits>[0], text, found), ...(followUps as unknown as SearchHit[]), ...(quotes as SearchHit[])], text));
      setDoneFor(text);
      setActive(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [text, tooShort, crm]);

  const sections = useMemo(() => {
    const local = help ? helpHits(help, q, (min) => !min || hasRole(role, min)) : [];
    return paletteSections({
      query: q,
      actions,
      destinations: [...navItems.map((i) => ({ href: i.href, label: i.label, description: i.description })), SYNC_DESTINATION, ...(hasRole(role, "technician") || aftersales ? [TEMPLATES_DESTINATION] : [])],
      assigned,
      assignedState,
      assignedTotal,
      recent,
      // Only results for exactly what is typed now — never the last search's while the next one runs.
      results: [...(tooShort || doneFor !== text ? [] : hits), ...local],
    });
  }, [help, q, role, aftersales, actions, navItems, assigned, assignedState, assignedTotal, recent, tooShort, hits, doneFor, text]);
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const current = Math.min(active, Math.max(flat.length - 1, 0));

  // Keep the highlighted row in view.
  useEffect(() => {
    document.getElementById(`palette-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, open]);

  const go = useCallback(
    (item: PaletteItem) => {
      if (item.type === "record") {
        const next = addRecent(readRecent(localStorage.getItem(RECENT_KEY)), { ...item.hit, score: 0 });
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      }
      setOpen(false);
      setQ("");
      router.push(item.type === "record" ? item.hit.link : item.href);
    },
    [router],
  );

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || ((e.key === "Home" || e.key === "End") && !q)) {
      e.preventDefault();
      setActive(nextIndex(current, e.key, flat.length));
    } else if (e.key === "Enter" && flat[current]) {
      e.preventDefault();
      go(flat[current]);
    }
  }

  const iconFor = (item: PaletteItem) => {
    if (item.type === "create") return actions.find((a) => a.key === item.key)?.icon ?? Search;
    if (item.type === "nav") return navItems.find((n) => n.href === item.href)?.icon ?? ArrowRight;
    return ICONS[item.hit.kind] ?? Search;
  };

  const row = (item: PaletteItem, i: number, mixed: boolean) => {
    const Icon = iconFor(item);
    const title = item.type === "record" ? item.hit.title : item.title;
    const subtitle = item.type === "record" ? item.hit.subtitle : item.subtitle;
    const on = i === current;
    return (
      <li key={item.id} role="presentation">
        <button
          type="button"
          id={`palette-${i}`}
          role="option"
          aria-selected={on}
          tabIndex={-1}
          onClick={() => go(item)}
          onMouseMove={() => setActive(i)}
          className={cn("flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left outline-none", on && "bg-accent ring-2 ring-inset ring-ring/60")}
        >
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", item.type === "create" ? "bg-primary/10 text-primary" : "text-muted-foreground")}>
            <Icon className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{title}</span>
            {subtitle && <span className="block truncate text-sm text-muted-foreground">{subtitle}</span>}
          </span>
          {item.type === "record" && mixed && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{KIND_LABEL[item.hit.kind]}</span>}
          {on && <CornerDownLeft className="hidden size-4 shrink-0 text-muted-foreground md:block" aria-hidden />}
        </button>
      </li>
    );
  };

  let i = 0;
  return (
    <D.Root open={open} onOpenChange={(o) => (o ? show() : setOpen(false))}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Content
          onKeyDown={onKeyDown}
          className="fixed inset-x-0 top-0 z-50 flex max-h-dvh flex-col border-b bg-card shadow-xl pt-safe md:inset-x-auto md:left-1/2 md:top-[10dvh] md:max-h-[75dvh] md:w-[min(40rem,calc(100vw-2rem))] md:-translate-x-1/2 md:rounded-2xl md:border"
        >
          <D.Title className="sr-only">Search and commands</D.Title>
          <D.Description className="sr-only">Create something, go to a page, or find clients, sites, tenders, opportunities, follow-ups, tickets, projects, tasks, material requests and help. Type a reference (TND-12, OPP-5, OGT-1024) to jump straight to it. Use the arrow keys and Enter.</D.Description>
          <div className="flex items-center gap-2 border-b px-3 py-2">
            {busy && !tooShort ? <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" aria-hidden /> : <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
            <input
              autoFocus
              type="text"
              inputMode="search"
              enterKeyHint="go"
              autoComplete="off"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              placeholder={SEARCH_PLACEHOLDER}
              aria-label="Search or type a command"
              role="combobox"
              aria-expanded
              aria-controls="palette-list"
              aria-activedescendant={flat.length ? `palette-${current}` : undefined}
              className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <D.Close className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground" aria-label="Close search">
              <X className="size-5" aria-hidden />
            </D.Close>
          </div>
          <div id="palette-list" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {missing && <p className="p-3 text-sm text-muted-foreground">Search needs database update 0071 — ask your administrator. Commands and Help still show below.</p>}
            {sections.map((sec) => (
              <section key={sec.key} role="group" aria-labelledby={`palette-h-${sec.key}`}>
                <h2 id={`palette-h-${sec.key}`} className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {sec.label}
                </h2>
                {sec.items.length ? (
                  <ul role="presentation">{sec.items.map((item) => row(item, i++, sec.key === "recent" || sec.key === "assigned"))}</ul>
                ) : (
                  <p className="flex min-h-10 items-center gap-2 px-3 text-sm text-muted-foreground">
                    {sec.key === "assigned" && assignedState === "loading" && <Loader2 className="size-4 animate-spin" aria-hidden />}
                    {sec.empty}
                  </p>
                )}
              </section>
            ))}
            {text && !flat.length && <NoMatch state={noMatchState({ tooShort, busy, answered: doneFor === text })} text={text} />}
          </div>
          <p className="hidden shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-2.5 text-xs leading-5 text-muted-foreground md:flex">
            <span><kbd className="rounded border px-1">↑</kbd> <kbd className="rounded border px-1">↓</kbd> move</span>
            <span><kbd className="rounded border px-1">Enter</kbd> open</span>
            <span><kbd className="rounded border px-1">Esc</kbd> close</span>
          </p>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** Short enough not to be cut off on a phone (the examples are in the empty state instead). */
export const SEARCH_PLACEHOLDER = "Search or type a command…";

/** What an empty result list means right now. */
export function noMatchState(o: { tooShort: boolean; busy: boolean; answered: boolean }): "short" | "searching" | "none" {
  if (o.tooShort) return "short";
  return o.busy || !o.answered ? "searching" : "none";
}

/** Nothing to show for what was typed: say why, and what to try. */
function NoMatch({ state, text }: { state: ReturnType<typeof noMatchState>; text: string }) {
  if (state === "searching")
    return (
      <p role="status" className="flex items-center gap-2 p-3 text-sm text-muted-foreground" data-no-match="searching">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Searching…
      </p>
    );
  return (
    <div role="status" className="grid gap-1 px-3 py-6 text-center" data-no-match={state}>
      <p className="font-medium">{state === "short" ? "Keep typing…" : <>Nothing matches “{text}”</>}</p>
      <p className="text-sm text-muted-foreground">
        {state === "short" ? "Type 2 or more letters, or a ticket number." : "Try a ticket number, a customer, site or project name, or a command like “ticket” or “daily update”."}
      </p>
    </div>
  );
}

