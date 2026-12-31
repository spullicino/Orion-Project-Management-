"use client";

import { AlertCircle, Loader2, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The one create pattern: a centred window on computers, a bottom sheet on phones. The title is at the
 * top, the fields scroll, and the footer (Cancel + the main button, e.g. Create) is always on screen —
 * never below the fold. Pressing Enter in a field submits, like any form.
 */
export function FormSheet({
  open = true,
  onClose,
  title,
  description,
  onSubmit,
  children,
  footer,
  error,
  busy = false,
  size = "md",
  requiredNote = true,
}: {
  open?: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  children: React.ReactNode;
  /** The buttons: Cancel first, the main (type="submit") last. */
  footer: React.ReactNode;
  /** What stopped the save (shown above the buttons; the field's own message is beside it). */
  error?: string | null;
  /** While saving: closing by tapping outside / Escape is ignored, so nothing typed is lost. */
  busy?: boolean;
  /** lg: room for two columns on computers. */
  size?: "md" | "lg";
  /** "* Required" key at the top. */
  requiredNote?: boolean;
}) {
  const formId = React.useId();
  return (
    <D.Root open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Content
          data-form-sheet
          onPointerDownOutside={(e) => {
            // A half-filled form isn't thrown away by a stray tap outside it.
            e.preventDefault();
          }}
          className={cn(
            "fixed z-50 flex flex-col bg-card shadow-xl outline-none",
            "inset-x-0 bottom-0 max-h-[94dvh] rounded-t-2xl",
            "md:inset-auto md:left-1/2 md:top-1/2 md:max-h-[88dvh] md:w-[calc(100vw-4rem)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl",
            size === "lg" ? "md:max-w-3xl" : "md:max-w-xl",
          )}
        >
          <div className="mx-auto mt-2 h-1.5 w-12 shrink-0 rounded-full bg-muted md:hidden" aria-hidden />
          <div className="flex shrink-0 items-start gap-3 border-b px-5 pb-3 pt-3 md:pt-5">
            <div className="grid min-w-0 flex-1 gap-0.5">
              <D.Title className="text-lg font-semibold">{title}</D.Title>
              {description ? <D.Description className="text-sm text-muted-foreground">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
            </div>
            <D.Close disabled={busy} className="-mr-2 -mt-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-5" aria-hidden />
              <span className="sr-only">Close</span>
            </D.Close>
          </div>
          <form id={formId} noValidate onSubmit={(e) => {
              // A form inside a picker window (e.g. quick-add customer) is portalled, but React still
              // bubbles its submit here: only this form's own submit creates.
              if (e.target !== e.currentTarget) return;
              onSubmit(e);
            }} className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 py-4" data-form-body>
            {requiredNote && (
              <p className="-mb-1 text-xs text-muted-foreground">
                <span className="text-destructive" aria-hidden>
                  *
                </span>{" "}
                Required
              </p>
            )}
            {children}
          </form>
          <div className="shrink-0 border-t bg-card px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3" data-form-footer>
            {error && (
              <p className="mb-2 flex items-start gap-2 text-sm text-destructive" role="alert" data-form-error>
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
              </p>
            )}
            {/* The form attribute ties the buttons to the form above (they sit outside it so they stay put). */}
            <FormIdContext.Provider value={formId}>
              <div className="flex flex-wrap items-center justify-end gap-2 [&>*]:max-md:flex-1">{footer}</div>
            </FormIdContext.Provider>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

const FormIdContext = React.createContext<string | undefined>(undefined);
/** The id of the FormSheet's form, for a submit button in its footer: <Button type="submit" form={useFormId()}>. */
export const useFormId = () => React.useContext(FormIdContext);

/** The footer's submit button (it sits outside the form, tied to it by id). */
export function SheetSubmit({ children, disabled, busy, variant, onClick, ...rest }: { children: React.ReactNode; disabled?: boolean; busy?: boolean; variant?: "default" | "outline"; onClick?: () => void } & { [k: `data-${string}`]: string | boolean | undefined }) {
  const form = useFormId();
  return (
    <Button type="submit" form={form} disabled={disabled || busy} variant={variant} onClick={onClick} {...rest}>
      {busy && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </Button>
  );
}
