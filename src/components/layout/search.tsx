"use client";

import { Building2, CircleHelp, Clock, FolderKanban, Loader2, MapPin, Package, Search, SquareCheckBig, Ticket, UserRound, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hasRole } from "@/lib/auth/roles";
import { RECENT_KEY, addRecent, groupHits, helpHits, readRecent, type SearchHit, type SearchKind } from "@/lib/search";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/types/database";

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

/** Search everywhere (database update 0071): tickets, customers, projects, tasks, materials and Help. */
export function SearchDialog({ role }: { role: AppRole }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [recent, setRecent] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [help, setHelp] = useState<Help | null>(null);
  const seq = useRef(0);

  const show = useCallback(() => {
    setRecent(readRecent(localStorage.getItem(RECENT_KEY)));
    setOpen(true);
    // Help is big: only loaded when the search is first opened.
    import("@/lib/help").then((m) => setHelp((h) => h ?? m.HELP_TOPICS));
  }, []);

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
      const { data, error } = await createClient().rpc("search_all", { p_q: text, p_limit: 6 });
      if (mine !== seq.current) return;
      setBusy(false);
      setMissing(!!error && /search_all/.test(error.message));
      setHits(error ? [] : ((data ?? []) as SearchHit[]));
      setActive(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [text, tooShort]);

  const groups = useMemo(() => {
    const local = help ? helpHits(help, q, (min) => !min || hasRole(role, min)) : [];
    return groupHits([...(tooShort ? [] : hits), ...local]);
  }, [hits, help, q, role, tooShort]);
  const flat = useMemo(() => (q.trim() ? groups.flatMap((g) => g.hits) : recent), [groups, q, recent]);

  const go = useCallback(
    (hit: SearchHit) => {
      const next = addRecent(readRecent(localStorage.getItem(RECENT_KEY)), { ...hit, score: 0 });
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      setOpen(false);
      setQ("");
      router.push(hit.link);
    },
    [router],
  );

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && flat[active]) {
      e.preventDefault();
      go(flat[active]);
    }
  }

  const row = (h: SearchHit, i: number) => {
    const Icon = ICONS[h.kind] ?? Search;
    return (
      <li key={`${h.kind}:${h.id}`}>
        <button
          type="button"
          onClick={() => go(h)}
          onMouseMove={() => setActive(i)}
          className={cn("flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left", i === active && "bg-accent")}
        >
          <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{h.title}</span>
            {h.subtitle && <span className="block truncate text-sm text-muted-foreground">{h.subtitle}</span>}
          </span>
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
          <D.Title className="sr-only">Search</D.Title>
          <D.Description className="sr-only">Find tickets, customers, sites, projects, tasks, material requests and help.</D.Description>
          <div className="flex items-center gap-2 border-b px-3 py-2">
            {busy && !tooShort ? <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" aria-hidden /> : <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
            <input
              autoFocus
              type="text"
              inputMode="search"
              enterKeyHint="go"
              autoComplete="off"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ticket number, customer, site, project, task…"
              aria-label="Search"
              className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <D.Close className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground" aria-label="Close search">
              <X className="size-5" aria-hidden />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {missing && <p className="p-3 text-sm text-muted-foreground">Search needs database update 0071 — ask your administrator. Help guides still show below.</p>}
            {!text &&
              (recent.length ? (
                <section>
                  <h2 className="flex items-center gap-1 px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Clock className="size-3.5" aria-hidden /> Recent
                  </h2>
                  <ul>{recent.map((h) => row(h, i++))}</ul>
                </section>
              ) : (
                <p className="p-3 text-sm text-muted-foreground">Type a ticket number (e.g. 1010), a customer, site, phone number, project or task.</p>
              ))}
            {text &&
              groups.map((g) => (
                <section key={g.key}>
                  <h2 className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</h2>
                  <ul>{g.hits.map((h) => row(h, i++))}</ul>
                </section>
              ))}
            {text && !busy && !groups.length && !tooShort && <p className="p-3 text-sm text-muted-foreground">Nothing found for “{text}”.</p>}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
