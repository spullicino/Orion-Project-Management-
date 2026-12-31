"use client";

import { Check, PackageSearch, X } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { pushRecent, readRecent } from "@/lib/recents";
import { matchesWords, searchWords } from "@/lib/text-search";
import { cn } from "@/lib/utils";
import type { Product } from "@/types/materials";

/**
 * Item name with a searchable product list: type a few letters and pick a product
 * (its unit is filled in), or keep typing for something that isn't in the list.
 */
export function ProductPicker({
  products,
  value,
  productId,
  onChange,
  label,
  invalid = false,
  onLeaveEmpty,
}: {
  invalid?: boolean;
  /** Focus left the box with nothing in it (for "say what you need" straight away). */
  onLeaveEmpty?: (next: HTMLElement | null) => void;
  products: Product[];
  value: string;
  productId: string | null;
  onChange: (v: { name: string; product: Product | null }) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  /**
   * The box is the phone's, not React's (an uncontrolled input): what's in it is exactly what was
   * typed, spaces and all. React never writes into it while someone types — on an iPhone a rewrite
   * (or a trim) between a space and the next letter loses the space ("cable twin" → "cabletwin").
   * The form hears every change; the box only takes the form's value when that changes from elsewhere
   * (a product picked from the list).
   */
  const box = useRef<HTMLInputElement>(null);
  const typed = useRef(value);
  const [text, setText] = useState(value);
  useLayoutEffect(() => {
    if (value === typed.current) return; // our own typing coming back: leave the box alone
    typed.current = value;
    if (box.current && box.current.value !== value) box.current.value = value;
    setText(value);
  }, [value]);
  const [active, setActive] = useState(0);
  const listId = useId();
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Nothing typed yet: the products this phone asked for lately come first.
  const [recent] = useState(() => readRecent("products"));
  const matches = useMemo(() => {
    const words = searchWords(text);
    if (!words.length && recent.length) {
      const byId = new Map(products.map((p) => [p.id, p]));
      const rec = recent.map((id) => byId.get(id)).filter((p): p is Product => !!p);
      return [...rec, ...products.filter((p) => !recent.includes(p.id))].slice(0, 30);
    }
    const list = products.filter((p) => matchesWords(`${p.name} ${p.category ?? ""} ${p.code ?? ""}`, words));
    return list.slice(0, 30);
  }, [products, text, recent]);
  const recentCount = text.trim() ? 0 : matches.filter((p) => recent.includes(p.id)).length;

  const pick = (p: Product) => {
    pushRecent("products", p.id);
    typed.current = p.name;
    if (box.current) box.current.value = p.name;
    setText(p.name);
    onChange({ name: p.name, product: p });
    setOpen(false);
  };

  const showList = open && products.length > 0 && (matches.length > 0 || text.trim().length > 0);
  return (
    <div className="relative flex-1">
      <Input
        ref={box}
        defaultValue={value}
        onChange={(e) => {
          const now = e.target.value;
          typed.current = now;
          setText(now);
          onChange({ name: now, product: null });
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        // Nothing is trimmed here — Send trims the ends.
        onBlur={(e) => {
          blurTimer.current = setTimeout(() => setOpen(false), 150);
          if (!e.currentTarget.value.trim()) onLeaveEmpty?.(e.relatedTarget as HTMLElement | null);
        }}
        onKeyDown={(e) => {
          // Esc closes this list only (the form around it notices the open list and stays open).
          if (e.key === "Escape" && showList) {
            e.preventDefault();
            return setOpen(false);
          }
          if (!showList || !matches.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(matches[active]);
          }
        }}
        placeholder={products.length ? "Search products, or type an item…" : "e.g. Plasterboard 12.5mm"}
        aria-label={label}
        aria-invalid={invalid || undefined}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && matches[active] ? `${listId}-${active}` : undefined}
        maxLength={200}
        // Product names aren't sentences: no autocorrect swapping words (and the space after them).
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className={cn(productId && "border-emerald-600/60 pr-9")}
      />
      {productId && <Check className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-emerald-700 dark:text-emerald-400" aria-label="From the product list" />}
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Products"
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg"
          onMouseDown={(e) => e.preventDefault()} // keep focus in the input while picking
        >
          <li role="presentation" className="pointer-events-none sticky top-0 z-10 -mx-1 -mt-1 flex items-center justify-end px-1 pt-1">
            <button type="button" onClick={() => setOpen(false)} className="pointer-events-auto flex size-9 items-center justify-center rounded-lg bg-popover text-muted-foreground hover:bg-accent" aria-label="Close the product list" data-product-close>
              <X className="size-4" aria-hidden />
            </button>
          </li>
          {matches.map((p, i) => [
            i === 0 && recentCount > 0 && (
              <li key="recent" role="presentation" className="px-3 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Recent
              </li>
            ),
            i === recentCount && recentCount > 0 && (
              <li key="all" role="presentation" className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                All products
              </li>
            ),
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onClick={() => pick(p)}
              className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm", i === active ? "bg-accent" : "hover:bg-accent/60")}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.name}</span>
                {(p.category || p.code) && <span className="block truncate text-xs text-muted-foreground">{[p.category, p.code].filter(Boolean).join(" · ")}</span>}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{p.unit}</span>
            </li>,
          ])}
          {!matches.length && (
            <li className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <PackageSearch className="size-4 shrink-0" aria-hidden /> Not in the product list — it&apos;ll be sent as you typed it.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
