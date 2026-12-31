"use client";

import { AlertCircle } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

/** Is a mouse button / pen held down right now? (Then a click is on its way.) */
let pointerHeld = false;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => (pointerHeld = e.pointerType !== "touch"), true);
  const up = () => setTimeout(() => (pointerHeld = false), 0);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", up, true);
}

/**
 * Run `fn` once the click that moved focus has finished. A message appearing under a field the moment
 * you press a button pushes that button down, and the click lands on nothing — so it waits.
 */
export function afterClick(fn: () => void) {
  if (typeof document === "undefined") return fn();
  if (!pointerHeld) return void setTimeout(fn, 0);
  document.addEventListener("pointerup", () => setTimeout(fn, 0), { once: true, capture: true });
}

/**
 * A field: label (with * when required), the control, then a hint or — beside it, in red — what's
 * wrong and how to fix it. The control gets id / aria-invalid / aria-describedby / aria-required.
 */
export function Field({
  id,
  label,
  required = false,
  hint,
  error,
  children,
  className,
  as = "div",
  onTouched,
}: {
  /** Called when someone types in the field and moves on — to check it then, not only on Create. */
  onTouched?: () => void;
  id: string;
  label: React.ReactNode;
  required?: boolean;
  hint?: React.ReactNode;
  error?: string | null;
  children: React.ReactElement<Record<string, unknown>>;
  className?: string;
  /** "fieldset" for a group of buttons / chips (the label becomes its legend). */
  as?: "div" | "fieldset";
}) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = React.cloneElement(children, {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    "aria-required": required || undefined,
  });
  const Label = as === "fieldset" ? "legend" : "label";
  const Wrap = as;
  const typed = React.useRef(false);
  return (
    <Wrap
      className={cn("grid min-w-0 content-start gap-1.5", className)}
      data-field={id}
      data-invalid={error ? "" : undefined}
      onInput={() => (typed.current = true)}
      onBlur={(e: React.FocusEvent<HTMLElement>) => {
        if (!onTouched) return;
        const next = e.relatedTarget as HTMLElement | null;
        if (e.currentTarget.contains(next)) return; // still inside this field
        // Leaving a text box you typed in: check it now.
        if (typed.current) return afterClick(onTouched);
        // Leaving a required box or picker empty, for another field of the same form: say it's needed.
        // Not when leaving to Cancel / ✕ (you're going), nor when a picker opens its list (focus goes there).
        const box = e.target as HTMLElement;
        const isText = box.tagName === "INPUT" || box.tagName === "TEXTAREA" || box.tagName === "BUTTON";
        const sameForm = !!next && !!box.closest("form") && (next.closest("form") === box.closest("form") || next.closest("[data-form-sheet]") === box.closest("[data-form-sheet]"));
        if (required && isText && sameForm && !next!.closest("[data-sheet-cancel], [data-sheet-close]")) afterClick(onTouched);
      }}
    >
      <Label {...(as === "fieldset" ? {} : { htmlFor: id })} className="text-sm font-medium">
        {label}
        {required && (
          <>
            <span className="text-destructive" aria-hidden>
              {" "}
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        )}
      </Label>
      {control}
      {error ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm text-destructive" data-field-error>
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </Wrap>
  );
}

/** Scroll to and focus the first field with an error (after a failed Create). */
export function focusFirstError(root: ParentNode | null = typeof document === "undefined" ? null : document) {
  requestAnimationFrame(() => {
    const el = root?.querySelector<HTMLElement>("[data-invalid] [aria-invalid='true'], [data-invalid] button, [data-invalid] input");
    const fold = el?.closest("details");
    if (fold && !fold.open) fold.open = true;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.focus({ preventScroll: true });
  });
}

/** "More options": the advanced fields, folded away until wanted. */
export function MoreOptions({ children, label = "More options", summary, defaultOpen = false }: { children: React.ReactNode; label?: string; summary?: string; defaultOpen?: boolean }) {
  return (
    <details className="group rounded-xl border" open={defaultOpen} data-more-options>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span className="inline-block transition-transform group-open:rotate-90" aria-hidden>
          ›
        </span>
        {label}
        {summary && <span className="min-w-0 truncate font-normal text-muted-foreground">· {summary}</span>}
      </summary>
      <div className="grid gap-4 border-t p-3">{children}</div>
    </details>
  );
}

/**
 * When to show each field's message: after Create was tapped (then they update as you fix them), or
 * once you've typed in a field and left it. `errors` is worked out from the values on every render, so
 * a message disappears as soon as the field is right. Nothing typed is ever cleared.
 */
export function useValidation(errors: Record<string, string>) {
  const [touched, setTouched] = React.useState<Record<string, true>>({});
  const [submitted, setSubmitted] = React.useState(false);
  return {
    error: (key: string): string | null => (submitted || touched[key] ? (errors[key] ?? null) : null),
    touch: (...keys: string[]) => setTouched((t) => (keys.every((k) => t[k]) ? t : { ...t, ...Object.fromEntries(keys.map((k) => [k, true as const])) })),
    /** On Create: true if it can be saved; otherwise shows every message and focuses the first. */
    check: (root?: ParentNode | null): boolean => {
      setSubmitted(true);
      if (!Object.keys(errors).length) return true;
      focusFirstError(root ?? (typeof document === "undefined" ? null : document.querySelector("[data-form-sheet]")));
      return false;
    },
    /** After a save that keeps the form open (e.g. Send & add another): start fresh. */
    reset: () => {
      setSubmitted(false);
      setTouched({});
    },
  };
}

/**
 * Has anything changed since the form opened (closing then asks before discarding)? Bump `version`
 * after a save that keeps the form open, so what's there then counts as the new starting point.
 */
export function useDirty(values: unknown, version = 0): boolean {
  const now = JSON.stringify(values);
  const [base, setBase] = React.useState({ version, snap: now });
  if (base.version !== version) {
    setBase({ version, snap: now });
    return false;
  }
  return now !== base.snap;
}
