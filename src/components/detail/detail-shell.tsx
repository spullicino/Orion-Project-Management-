"use client";

import { MoreHorizontal, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * The shared shell for a detail page or panel (Ticket, Task, General task, Project):
 *
 *  - DetailHeader: reference, title, status, then where / who / when, and the next action.
 *    On computers its toolbar (primary action + More) stays at the top while you scroll.
 *  - StickyActions: on phones, the next actions stay at the bottom (above the tab bar),
 *    opaque and clear of the safe area; hidden while you type so they never cover the keyboard.
 *  - OverflowMenu: everything else, with destructive actions last, in red, after a divider —
 *    never beside the routine buttons (each still asks for confirmation).
 */

export type DetailMeta = { key: string; icon?: LucideIcon; label: string; value: React.ReactNode; hidden?: boolean };
export type DetailSection = { id: string; label: string; count?: number | null };

/** Avatar + name (never an avatar alone). */
export function PersonChip({ name, src, className, size = 24 }: { name: string; src?: string | null; className?: string; size?: number }) {
  const [first, ...rest] = name.trim().split(/\s+/);
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)} data-person-chip>
      <UserAvatar person={{ first_name: first ?? name, last_name: rest.join(" ") || null }} src={src} size={size} />
      <span className="truncate font-medium">{name}</span>
    </span>
  );
}

/** Jump links to the parts of a long detail (comments, visits, files, history…) — no page-hopping. */
export function SectionLinks({ sections, className }: { sections: DetailSection[]; className?: string }) {
  const shown = sections.filter((s) => s.count == null || s.count > 0);
  if (shown.length < 2) return null;
  return (
    <nav aria-label="On this page" className={cn("-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]", className)} data-section-links>
      {shown.map((s) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          onClick={(e) => {
            const el = document.getElementById(s.id);
            if (!el) return;
            e.preventDefault();
            el.scrollIntoView({ behavior: "smooth", block: "start" });
            // Keyboard users land on the section, not back at the top.
            if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
            el.focus({ preventScroll: true });
          }}
          className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border bg-card px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {s.label}
          {s.count != null && <span className="text-xs tabular-nums">{s.count}</span>}
        </a>
      ))}
    </nav>
  );
}

export type OverflowItem = {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  href?: string;
  /** Deletes or otherwise can't be undone: shown last, in red, after a divider. Its handler must confirm. */
  destructive?: boolean;
  hidden?: boolean;
};

/** "More" — the actions that aren't the next one. Destructive ones are separated at the bottom. */
export function OverflowMenu({ items, label = "More actions", className }: { items: OverflowItem[]; label?: string; className?: string }) {
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length) return null;
  const routine = shown.filter((i) => !i.destructive);
  const danger = shown.filter((i) => i.destructive);
  const row = (i: OverflowItem) => {
    const inner = (
      <>
        {i.icon && <i.icon aria-hidden />}
        {i.label}
      </>
    );
    return i.href ? (
      <DropdownMenuItem key={i.key} asChild destructive={i.destructive} data-overflow-item={i.key}>
        <Link href={i.href}>{inner}</Link>
      </DropdownMenuItem>
    ) : (
      <DropdownMenuItem key={i.key} destructive={i.destructive} onSelect={i.onSelect} data-overflow-item={i.key} data-destructive={i.destructive || undefined}>
        {inner}
      </DropdownMenuItem>
    );
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label={label} className={className} data-overflow-trigger>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {routine.map(row)}
        {danger.length > 0 && routine.length > 0 && <DropdownMenuSeparator />}
        {danger.map(row)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Reference · status, title, meta (where / who / when), section links. `actions` is the toolbar for
 * computers (primary first, then More): it stays at the top of the page / panel while you scroll, with
 * the title repeated small only once the big one has scrolled away.
 */
export function DetailHeader({
  reference,
  status,
  title,
  titleAs: H = "h1",
  meta = [],
  sections = [],
  actions,
  mobileActions,
  className,
  toolbarClassName,
  stickyTop = "md:top-0",
  compactMeta = false,
}: {
  /** Two columns of meta on phones too (short values), so the page content starts sooner. */
  compactMeta?: boolean;
  /** Room for a panel's close button, etc. */
  toolbarClassName?: string;
  reference?: React.ReactNode;
  status?: React.ReactNode;
  title: React.ReactNode;
  titleAs?: "h1" | "h2";
  meta?: DetailMeta[];
  sections?: DetailSection[];
  /** Computers: primary next action first, then More. */
  actions?: React.ReactNode;
  /** Phones: shown in the header (e.g. a project's primary action, where there's no sticky footer). */
  mobileActions?: React.ReactNode;
  className?: string;
  /** Where the toolbar sticks on computers (a page under a banner may need more). */
  stickyTop?: string;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    // "Scrolled away" = gone under the toolbar (about 64px), not just off the screen.
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting), { threshold: 0, rootMargin: "-64px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const shownMeta = meta.filter((m) => !m.hidden && m.value != null && m.value !== "");
  // The toolbar is a sibling of the header, not inside it: a sticky element only sticks within its
  // parent, so it must sit in the page / panel itself to stay put for the whole scroll.
  return (
    <>
      {actions && (
        <div
          className={cn("z-20 -mx-1 hidden items-center gap-2 bg-background px-1 py-2 md:sticky md:flex", stickyTop, scrolled && "border-b shadow-[0_4px_12px_-8px_rgba(0,0,0,0.15)]", toolbarClassName)}
          data-detail-toolbar
          role="toolbar"
          aria-label="Actions"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
            {reference && <span className="min-w-0 max-w-[50%] shrink truncate font-semibold text-muted-foreground">{reference}</span>}
            {scrolled && (
              <span className="min-w-0 truncate font-semibold" aria-hidden>
                {title}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        </div>
      )}
      <header className={cn("grid gap-2", className)} data-detail-header>
      <div className={cn("flex flex-wrap items-center gap-2 text-sm text-muted-foreground", actions && "md:hidden")}>
        {reference && <span className="font-semibold">{reference}</span>}
      </div>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <H ref={titleRef} className="min-w-0 flex-1 break-words text-2xl font-bold tracking-tight" data-detail-title>
          {title}
        </H>
      </div>
      {status && <div className="flex flex-wrap items-center gap-2" data-detail-status>{status}</div>}
      {shownMeta.length > 0 && (
        <dl className={cn("grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2", compactMeta && "grid-cols-2 gap-x-3")} data-detail-meta>
          {shownMeta.map((m) => (
            <div key={m.key} className="flex min-w-0 items-center gap-2" data-meta={m.key}>
              {m.icon && <m.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              {/* For screen readers — unless the text already says it ("Due 2 Jan", "Opened …"). */}
              {!(typeof m.value === "string" && m.value.toLowerCase().startsWith(m.label.toLowerCase())) && <dt className="sr-only">{m.label}</dt>}
              <dd className="min-w-0 flex-1 truncate">{m.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {mobileActions && <div className="flex flex-wrap gap-2 md:hidden">{mobileActions}</div>}
      <SectionLinks sections={sections} className="mt-1" />
      </header>
    </>
  );
}

/**
 * Phones only: the next actions, stuck to the bottom. `inSheet` for a panel (sticks to the panel's
 * bottom); otherwise it sits above the bottom tab bar. Hidden while a text field is focused, so it never
 * covers what you're typing (the field's own Send button is right there).
 */
export function StickyActions({
  children,
  inSheet = false,
  label = "Next actions",
  className,
}: {
  children: React.ReactNode;
  inSheet?: boolean;
  label?: string;
  /** In a panel with bottom padding, a matching negative bottom (e.g. -bottom-10 for pb-10): sticky
   *  positions are measured inside the padding, so without it content shows below the bar. */
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (t: EventTarget | null) =>
      t instanceof HTMLElement && !ref.current?.contains(t) && (t.matches("textarea, [contenteditable='true']") || (t instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "file"].includes(t.type)));
    const onIn = (e: FocusEvent) => setTyping(isField(e.target));
    const onOut = () => setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      data-sticky-actions
      data-typing={typing || undefined}
      className={cn(
        "sticky z-30 -mx-4 mt-2 border-t bg-card px-4 pt-2 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] md:hidden",
        inSheet ? "-mx-5 bottom-0 px-5 pb-2" : "bottom-[calc(4rem+env(safe-area-inset-bottom))] pb-2",
        className,
        typing && "hidden",
      )}
    >
      <div className="flex items-stretch gap-2 [&>*]:min-w-0 [&>*]:flex-1">{children}</div>
    </div>
  );
}

/** A native select that looks like a footer / toolbar button (one tap opens the phone's own picker). */
export function SelectButton({
  label,
  icon: Icon,
  value,
  onChange,
  disabled,
  children,
  className,
  ...rest
}: {
  label: string;
  icon?: LucideIcon;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
} & { [k: `data-${string}`]: string | boolean | undefined }) {
  return (
    <label className={cn("relative inline-flex h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border bg-card px-3 text-sm font-medium shadow-xs hover:bg-accent focus-within:ring-2 focus-within:ring-ring", disabled && "opacity-50", className)}>
      {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
      <span className="truncate">{label}</span>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 cursor-pointer text-base opacity-0"
        {...rest}
      >
        {children}
      </select>
    </label>
  );
}
