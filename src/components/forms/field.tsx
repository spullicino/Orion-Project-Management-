"use client";

import { AlertCircle } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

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
}: {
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
  return (
    <Wrap className={cn("grid min-w-0 content-start gap-1.5", className)} data-field={id} data-invalid={error ? "" : undefined}>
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
