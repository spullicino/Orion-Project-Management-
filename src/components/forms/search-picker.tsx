"use client";

import { Check, ChevronDown, Plus, Search, X, type LucideIcon } from "lucide-react";
import { Dialog as D } from "radix-ui";
import * as React from "react";
import { UserAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pushRecent, readRecent, searchItems, type Searchable } from "@/lib/recents";
import { useVisualViewport } from "./use-visual-viewport";
import { cn } from "@/lib/utils";

/**
 * A searchable picker instead of a long dropdown (people, customers, sites, projects, products…).
 * Tap the field → a search box with the recent picks first, then everyone A–Z. Type to narrow,
 * arrow keys + Enter work. A bottom sheet on phones, a small window on computers.
 */
export type PickItem = Searchable & {
  /** Show a round photo / initials (people). */
  person?: boolean;
  avatarSrc?: string | null;
  icon?: LucideIcon;
  disabled?: boolean;
};

type Common = {
  id?: string;
  items: PickItem[];
  /** Shown on the field when nothing is chosen. */
  placeholder: string;
  /** The window's title, e.g. "Choose a customer". */
  title: string;
  searchPlaceholder?: string;
  /** localStorage key for "recent first" (e.g. "people"). */
  recentKey?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  /** A way out when it isn't in the list, e.g. "+ New customer" (gets what was typed). */
  addNew?: { label: string; onAdd: (typed: string) => void };
  emptyText?: string;
  /** Always at the top (e.g. "Other job (not a project)"), before Recent. */
  pinned?: PickItem[];
  /** The list was closed without choosing anything (✕, Esc) — e.g. to say a required field is still empty. */
  onDismiss?: () => void;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
  /** When there is no <label for> (e.g. beside a button). */
  "aria-label"?: string;
  "aria-labelledby"?: string;
};

export function SearchPicker({
  value,
  onChange,
  clearable = true,
  noneLabel,
  ...p
}: Common & {
  value: string | null;
  onChange: (id: string | null, item: PickItem | null) => void;
  clearable?: boolean;
  /** An explicit "nobody / none" choice at the top (e.g. "Not assigned yet"). */
  noneLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const chosen = [...(p.pinned ?? []), ...p.items].find((i) => i.id === value) ?? null;
  return (
    <>
      {/* One icon only: the chosen item's own (folder, photo…) replaces the field's. */}
      <PickerField {...p} icon={chosen && (chosen.icon || chosen.person) ? undefined : p.icon} open={open} setOpen={setOpen} clear={clearable && chosen ? () => onChange(null, null) : undefined}>
        {chosen ? <ItemLabel item={chosen} /> : <span className="truncate text-muted-foreground">{p.placeholder}</span>}
      </PickerField>
      {open && (
        <PickerSheet
          {...p}
          selected={value ? [value] : []}
          noneLabel={noneLabel}
          onNone={() => {
            onChange(null, null);
            setOpen(false);
          }}
          onPick={(item) => {
            if (p.recentKey) pushRecent(p.recentKey, item.id);
            onChange(item.id, item);
            setOpen(false);
          }}
          onClose={() => {
            setOpen(false);
            if (!value) p.onDismiss?.();
          }}
        />
      )}
    </>
  );
}

/** Several at once (e.g. who works on a project): ticks, then Done. Chosen ones show as chips. */
export function MultiSearchPicker({ value, onChange, ...p }: Common & { value: string[]; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = React.useState(false);
  const chosen = value.map((id) => p.items.find((i) => i.id === id)).filter((x): x is PickItem => !!x);
  return (
    <div className="grid gap-2">
      <PickerField {...p} open={open} setOpen={setOpen}>
        <span className="truncate text-muted-foreground">{chosen.length ? `${chosen.length} chosen — add or remove` : p.placeholder}</span>
      </PickerField>
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen">
          {chosen.map((c) => (
            <li key={c.id} className="inline-flex h-9 max-w-full items-center gap-1.5 rounded-full border bg-muted/50 pl-1 text-sm" data-picked={c.id}>
              {c.person ? <UserAvatar person={personOf(c.label)} src={c.avatarSrc} size={26} /> : <span className="w-1.5" />}
              <span className="truncate">{c.label}</span>
              <button type="button" onClick={() => onChange(value.filter((x) => x !== c.id))} aria-label={`Remove ${c.label}`} className="hit-44 flex size-9 items-center justify-center rounded-full hover:bg-accent">
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <PickerSheet
          {...p}
          multi
          selected={value}
          onPick={(item) => onChange(value.includes(item.id) ? value.filter((x) => x !== item.id) : [...value, item.id])}
          onClose={() => {
            if (p.recentKey && value.length) pushRecent(p.recentKey, value);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

const personOf = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return { first_name: first ?? name, last_name: rest.join(" ") || null };
};

function ItemLabel({ item }: { item: PickItem }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {item.person ? <UserAvatar person={personOf(item.label)} src={item.avatarSrc} size={26} /> : item.icon ? <item.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
      <span className="min-w-0 truncate">
        {item.label}
        {item.sub && <span className="text-muted-foreground"> · {item.sub}</span>}
      </span>
    </span>
  );
}

function PickerField({
  id,
  children,
  open,
  setOpen,
  disabled,
  icon: Icon,
  clear,
  className,
  ...aria
}: Common & { children: React.ReactNode; open: boolean; setOpen: (o: boolean) => void; clear?: () => void }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-1", className)}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id ?? "picker"}-sheet` : undefined}
        aria-invalid={aria["aria-invalid"]}
        aria-describedby={aria["aria-describedby"]}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        aria-required={aria["aria-required"]}
        data-picker-field
        className={cn(
          "flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-base shadow-xs hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:text-sm",
          aria["aria-invalid"] && "border-destructive ring-1 ring-destructive/40",
        )}
      >
        {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        <span className="flex min-w-0 flex-1">{children}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {clear && (
        <Button type="button" variant="ghost" size="icon" onClick={clear} aria-label="Clear" disabled={disabled}>
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}

function PickerSheet({
  id,
  pinned = [],
  items,
  title,
  searchPlaceholder = "Search",
  recentKey,
  addNew,
  emptyText,
  selected,
  multi = false,
  noneLabel,
  onNone,
  onPick,
  onClose,
}: Common & { selected: string[]; multi?: boolean; noneLabel?: string; onNone?: () => void; onPick: (item: PickItem) => void; onClose: () => void }) {
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState(0);
  const [recent] = React.useState(() => (recentKey ? readRecent(recentKey) : []));
  const listId = React.useId();
  const { recent: rec, rest } = React.useMemo(() => searchItems(items, q, recent), [items, q, recent]);
  const pins = React.useMemo(() => (q.trim() ? searchItems(pinned, q).rest : pinned), [pinned, q]);
  const flat = [...pins, ...rec, ...rest].filter((i) => !i.disabled);
  const vv = useVisualViewport();
  const searchRef = React.useRef<HTMLInputElement>(null);
  // Phones: the search box is always at the top (whatever the list's length) and the list ends at the
  // keyboard, so what you're searching for is never under it.
  const vars = vv ? ({ "--vv-top": `${Math.round(vv.offsetTop + 48)}px`, "--vv-h": `${Math.round(vv.height - 48)}px` } as React.CSSProperties) : undefined;
  const shownRest = rest.slice(0, 200);
  const choose = (i: PickItem | undefined) => i && !i.disabled && onPick(i);
  const row = (i: PickItem) => {
    const on = selected.includes(i.id);
    const isActive = flat[active]?.id === i.id;
    return (
      <li key={i.id} role="option" aria-selected={on} id={`${listId}-${i.id}`}>
        <button
          type="button"
          disabled={i.disabled}
          onClick={() => choose(i)}
          onMouseMove={() => setActive(flat.findIndex((x) => x.id === i.id))}
          className={cn("flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm disabled:opacity-50", isActive && "bg-accent", on && "font-semibold")}
          data-pick-item={i.id}
        >
          {i.person ? <UserAvatar person={personOf(i.label)} src={i.avatarSrc} size={30} /> : i.icon ? <i.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
          <span className="min-w-0 flex-1">
            <span className="block truncate">{i.label}</span>
            {i.sub && <span className="block truncate text-xs font-normal text-muted-foreground">{i.sub}</span>}
          </span>
          {multi ? (
            <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border", on && "border-primary bg-primary text-primary-foreground")} aria-hidden>
              {on && <Check className="size-4" />}
            </span>
          ) : (
            on && <Check className="size-4 shrink-0 text-primary" aria-hidden />
          )}
        </button>
      </li>
    );
  };
  return (
    <D.Root open onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[60] bg-black/30" />
        <D.Content
          id={`${id ?? "picker"}-sheet`}
          data-picker-sheet
          style={vars}
          // Esc / × close this list only — the form under it stays as it was.
          onEscapeKeyDown={(e) => e.stopPropagation()}
          // Straight into the search box (not the × at the top), so typing and Enter work at once.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            searchRef.current?.focus();
          }}
          className={cn(
            "fixed z-[60] flex flex-col bg-card shadow-xl outline-none",
            "inset-x-0 top-[var(--vv-top,3rem)] h-[var(--vv-h,calc(100dvh-3rem))] rounded-t-2xl",
            "md:inset-auto md:left-1/2 md:top-[12vh] md:h-auto md:max-h-[70vh] md:w-[calc(100vw-4rem)] md:max-w-md md:-translate-x-1/2 md:rounded-2xl",
          )}
        >
          <div className="flex items-center gap-2 border-b px-4 pb-3 pt-4">
            <D.Title className="min-w-0 flex-1 truncate text-base font-semibold">{title}</D.Title>
            <D.Description className="sr-only">{rec.length ? "Type to search. The ones you picked lately are listed first, under Recent." : "Type to search."}</D.Description>
            {multi && (
              <Button type="button" size="sm" onClick={onClose} data-picker-done>
                Done{selected.length ? ` (${selected.length})` : ""}
              </Button>
            )}
            <D.Close className="-mr-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent" data-picker-close>
              <X className="size-5" aria-hidden />
              <span className="sr-only">Close the list</span>
            </D.Close>
          </div>
          <div className="px-4 pt-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                ref={searchRef}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((a) => Math.min(flat.length - 1, a + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((a) => Math.max(0, a - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    choose(flat[active]);
                  }
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                role="combobox"
                aria-expanded
                aria-controls={listId}
                aria-activedescendant={flat[active] ? `${listId}-${flat[active].id}` : undefined}
                className="pl-9"
                data-picker-search
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2">
            <ul id={listId} role="listbox" aria-multiselectable={multi || undefined} aria-label={title} className="grid gap-0.5">
              {noneLabel && !q && (
                <li role="option" aria-selected={!selected.length}>
                  <button type="button" onClick={onNone} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left text-sm text-muted-foreground hover:bg-accent">
                    <span className="flex size-[30px] items-center justify-center rounded-full border border-dashed" aria-hidden />
                    {noneLabel}
                    {!selected.length && <Check className="ml-auto size-4 text-primary" aria-hidden />}
                  </button>
                </li>
              )}
              {pins.map(row)}
              {rec.length > 0 && (
                <>
                  <li role="presentation" className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground" data-picker-group="recent">
                    Recent
                  </li>
                  {rec.map(row)}
                  <li role="presentation" className="px-2 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    All
                  </li>
                </>
              )}
              {shownRest.map(row)}
              {!flat.length && <li className="p-3 text-sm text-muted-foreground">{q ? `Nothing matches “${q}”.` : (emptyText ?? "Nothing to choose from yet.")}</li>}
              {rest.length > shownRest.length && <li className="p-3 text-xs text-muted-foreground">Showing the first {shownRest.length} — type to narrow it down.</li>}
            </ul>
            {addNew && (
              <Button
                type="button"
                variant="outline"
                className="mx-2 mt-2 w-[calc(100%-1rem)]"
                onClick={() => {
                  addNew.onAdd(q.trim());
                  onClose();
                }}
              >
                <Plus aria-hidden /> {addNew.label}
                {q.trim() ? `: “${q.trim()}”` : ""}
              </Button>
            )}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/**
 * A toolbar button that opens the same searchable list (e.g. the ticket's "Assign" button) —
 * for when the choice saves straight away rather than filling a form field.
 */
export function SearchPickerButton({
  label,
  icon: Icon,
  items,
  value,
  onChange,
  title,
  searchPlaceholder,
  recentKey,
  noneLabel,
  disabled,
  className,
  ...rest
}: {
  label: string;
  icon?: LucideIcon;
  items: PickItem[];
  value: string | null;
  onChange: (id: string | null) => void;
  title: string;
  searchPlaceholder?: string;
  recentKey?: string;
  noneLabel?: string;
  disabled?: boolean;
  className?: string;
} & { [k: `data-${string}`]: string | boolean | undefined }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn("inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-md border bg-card px-3 text-sm font-medium shadow-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", className)}
        {...rest}
      >
        {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
        <span className="truncate">{label}</span>
      </button>
      {open && (
        <PickerSheet
          items={items}
          placeholder={label}
          title={title}
          searchPlaceholder={searchPlaceholder}
          recentKey={recentKey}
          selected={value ? [value] : []}
          noneLabel={noneLabel}
          onNone={() => {
            setOpen(false);
            if (value) onChange(null);
          }}
          onPick={(item) => {
            setOpen(false);
            if (recentKey) pushRecent(recentKey, item.id);
            if (item.id !== value) onChange(item.id);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
