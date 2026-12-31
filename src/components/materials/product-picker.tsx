"use client";

import { Check, PackageSearch, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { pushRecent, readRecent } from "@/lib/recents";
import { findProducts, mergeProducts, type CatalogueAnswer } from "@/lib/product-search";
import { searchWords } from "@/lib/text-search";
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
  onFound,
  inline = false,
}: {
  /** The list opens in the page, pushing what's below down, instead of over it (rows with fields underneath). */
  inline?: boolean;
  /** Products the server search found that weren't in the list (to keep them on the phone). */
  onFound?: (found: Product[]) => void;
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
   * The box is set up exactly like the item's Note box, which keeps every space on iPhones: a plain
   * text box (none of the list-box accessibility roles on it, which the iPhone keyboard reads),
   * the phone's own autocorrect settings, and the value straight from the form — never trimmed or
   * rewritten while typing (Send trims the ends). The product list beside it is reached with ↓ / ↑.
   */
  const box = useRef<HTMLInputElement>(null);
  const text = value;
  const [active, setActive] = useState(0);
  const listId = useId();
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // While online, the whole catalogue is searched on the server too (the copy on the phone can be
  // old or cut short); what it finds is added to the list. A moment after the last key, so typing
  // isn't slowed. A plain GET (/api/products/search), so it works even on a phone still running an
  // older version of the app.
  const [found, setFound] = useState<Product[]>([]);
  const [server, setServer] = useState<{ query: string; state: "searching" | "done" | "failed"; answer?: CatalogueAnswer }>({ query: "", state: "done" });
  const query = searchWords(text).join(" ");
  useEffect(() => {
    if (!open || query.length < 2 || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setServer({ query, state: "searching" });
      try {
        const res = await fetch(`/api/products/search?q=${encodeURIComponent(query)}`, { signal: ctl.signal, cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const answer = (await res.json()) as CatalogueAnswer;
        setServer({ query, state: "done", answer });
        if (answer.products.length) {
          setFound((f) => mergeProducts(f, answer.products));
          onFound?.(answer.products);
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") setServer({ query, state: "failed" });
      }
    }, 250);
    return () => {
      ctl.abort();
      clearTimeout(t);
    };
  }, [open, query, onFound]);
  const serverNow = server.query === query ? server : null; // only what was asked about this text
  const all = useMemo(() => mergeProducts(products, found), [products, found]);

  // Nothing typed yet: the products this phone asked for lately come first.
  const [recent] = useState(() => readRecent("products"));
  const { matches, total } = useMemo(() => {
    if (!searchWords(text).length) {
      const byId = new Map(all.map((p) => [p.id, p]));
      const rec = recent.map((id) => byId.get(id)).filter((p): p is Product => !!p);
      return { matches: [...rec, ...all.filter((p) => !recent.includes(p.id))].slice(0, 30), total: all.length };
    }
    const r = findProducts(all, text, 30);
    return { matches: r.shown, total: r.total };
  }, [all, text, recent]);
  const recentCount = text.trim() ? 0 : matches.filter((p) => recent.includes(p.id)).length;

  const pick = (p: Product) => {
    pushRecent("products", p.id);
    onChange({ name: p.name, product: p });
    setOpen(false);
  };

  const searching = query.length >= 2;
  const showList = open && (matches.length > 0 || text.trim().length > 0) && (all.length > 0 || searching);
  // The top line of the list always says something — never an empty box.
  const status = !searching
    ? matches.length
      ? recentCount
        ? "Recent first — or type to search"
        : `${all.length} products — type to search`
      : "Type to search the products"
    : serverNow?.state === "searching" && !matches.length
      ? "Searching all products…"
      : matches.length
        ? total > matches.length
          ? `Best ${matches.length} of ${total} — type another word to narrow it down`
          : `${total} ${total === 1 ? "product matches" : "products match"}`
        : serverNow?.state === "failed"
          ? "Couldn't search the full product list — check the signal"
          : serverNow?.state === "searching"
            ? "Searching all products…"
            : `No product matches “${text.trim()}”`;
  return (
    <div className="relative flex-1" data-list-open={showList ? "" : undefined}>
      <Input
        ref={box}
        value={value}
        onChange={(e) => {
          onChange({ name: e.target.value, product: null });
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
        aria-describedby={`${listId}-hint`}
        maxLength={200}
        className={cn(productId && "border-emerald-600/60 pr-9")}
      />
      <span id={`${listId}-hint`} className="sr-only">
        {showList ? `${status}.${matches.length ? " Press down arrow to choose one." : ""}` : ""}
      </span>
      {productId && <Check className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-emerald-700 dark:text-emerald-400" aria-label="From the product list" />}
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Products"
          className={cn("max-h-72 overflow-y-auto rounded-xl border bg-popover p-1", inline ? "relative mt-1 max-h-64 shadow-sm" : "absolute inset-x-0 top-full z-50 mt-1 shadow-lg")}
          data-inline={inline || undefined}
          onMouseDown={(e) => e.preventDefault()} // keep focus in the input while picking
        >
          <li role="presentation" className="sticky top-0 z-10 -mx-1 -mt-1 flex items-center gap-2 border-b bg-popover py-0.5 pl-3 pr-1">
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" data-product-status>
              {status}
            </span>
            <button type="button" onClick={() => setOpen(false)} className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent" aria-label="Close the product list" data-product-close>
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
          {searching && total > matches.length && (
            <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground" data-more-products>
              Best {matches.length} of {total} — type another word to narrow it down.
            </li>
          )}
          {!matches.length && !(serverNow?.state === "searching") && (
            <li role="presentation" className="grid gap-1 px-3 py-2 text-sm text-muted-foreground" data-no-match>
              <span className="flex items-center gap-2">
                <PackageSearch className="size-4 shrink-0" aria-hidden /> Not in the product list — it&apos;ll be sent as you typed it.
              </span>
              {!!serverNow?.answer?.retired.length && (
                <span className="text-xs" data-retired-match>
                  Retired in Products: {serverNow.answer.retired.join(", ")}. A manager can bring it back.
                </span>
              )}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
