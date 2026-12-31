"use client";

import { AlertCircle, Loader2, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useVisualViewport } from "./use-visual-viewport";

/** The window's frame: bottom sheet on phones (above the keyboard), centred window on computers. */
const FRAME = cn(
  "fixed z-50 flex flex-col bg-card shadow-xl outline-none",
  // Phones: sits on top of the keyboard (--vv-bottom) and never taller than what's visible (--vv-max).
  "inset-x-0 bottom-[var(--vv-bottom,0px)] max-h-[min(94dvh,var(--vv-max,94dvh))] rounded-t-2xl",
  "md:inset-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[88dvh] md:w-[calc(100vw-4rem)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl",
);

/** Is focus in a box whose list is open (e.g. the product list under an item)? Then Esc is for that, not the form. */
function inOpenList() {
  const el = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
  if (!el) return false;
  return (el.getAttribute("role") === "combobox" && el.getAttribute("aria-expanded") === "true") || !!el.closest("[data-list-open]");
}

type SheetCtx = { formId: string; requestClose: () => void; busy: boolean };
const SheetContext = React.createContext<SheetCtx | null>(null);

/**
 * The one create pattern: a centred window on computers, a bottom sheet on phones. The title is at the
 * top, the fields scroll, and the footer (Cancel + the main button, e.g. Create) is always on screen —
 * never below the fold, nor under the phone's keyboard. Pressing Enter in a field submits, like any form.
 *
 * Nothing typed is lost by accident: a tap outside does nothing, and closing (Esc, ×, Cancel) a form
 * with something in it asks "Discard what you've entered?" first.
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
  dirty = false,
  size = "md",
  requiredNote = true,
}: {
  open?: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  children: React.ReactNode;
  /** The buttons: <SheetCancel /> first, the main <SheetSubmit> last. */
  footer: React.ReactNode;
  /** What stopped the save (shown above the buttons; the field's own message is beside it). */
  error?: string | null;
  /** While saving the form can't be closed. */
  busy?: boolean;
  /** Something has been entered: closing asks before throwing it away. */
  dirty?: boolean;
  /** lg: room for two columns on computers. */
  size?: "md" | "lg";
  /** "* Required" key at the top. */
  requiredNote?: boolean;
}) {
  const formId = React.useId();
  const [confirming, setConfirming] = React.useState(false);
  const body = React.useRef<HTMLFormElement>(null);
  const vv = useVisualViewport(open);
  const requestClose = React.useCallback(() => {
    if (busy) return;
    if (dirty) setConfirming(true);
    else onClose();
  }, [busy, dirty, onClose]);

  // The keyboard has just opened (the visible part shrank a lot): bring the field being typed in into
  // view — once, and only if it's hidden. Never while typing: moving the page under a phone's keyboard
  // mid-word can make it drop what was just typed.
  const lastKeyboard = React.useRef(0);
  const lastTyped = React.useRef(0);
  const keyboard = vv?.keyboard ?? 0;
  React.useEffect(() => {
    const opened = keyboard - lastKeyboard.current > 120;
    lastKeyboard.current = keyboard;
    if (!opened) return;
    // Wait for the keyboard to finish sliding up; give up if typing has started meanwhile.
    const t = setTimeout(() => {
      if (Date.now() - lastTyped.current < 1500) return;
      const el = document.activeElement;
      const box = body.current;
      if (!(el instanceof HTMLElement) || !box?.contains(el)) return;
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (r.top < b.top || r.bottom > b.bottom) el.scrollIntoView({ block: "nearest" });
    }, 350);
    return () => clearTimeout(t);
  }, [keyboard]);

  const vars = vv ? ({ "--vv-bottom": `${vv.keyboard}px`, "--vv-max": `${Math.round(vv.height - 8)}px` } as React.CSSProperties) : undefined;
  return (
    <D.Root open={open} onOpenChange={(o) => !o && requestClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Content
          data-form-sheet
          style={vars}
          onInput={() => (lastTyped.current = Date.now())}
          // A half-filled form isn't thrown away by a stray tap outside it. With something entered, the
          // tap says so: "Discard what you've entered?" (Keep editing is the default).
          onFocusOutside={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => {
            e.preventDefault();
            const t = e.target as HTMLElement | null;
            if (t?.closest("[data-sonner-toaster]")) return; // tapping a toast's button
            if (dirty && !busy) setConfirming(true);
          }}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            if (inOpenList()) return; // the open list closes itself
            if (confirming) setConfirming(false);
            else requestClose();
          }}
          className={cn(FRAME, size === "lg" ? "md:max-w-3xl" : "md:max-w-xl")}
        >
          <div className="mx-auto mt-2 h-1.5 w-12 shrink-0 rounded-full bg-muted md:hidden" aria-hidden />
          <div className="flex shrink-0 items-start gap-3 border-b px-5 pb-3 pt-3 md:pt-5" data-form-header>
            <div className="grid min-w-0 flex-1 gap-0.5">
              <D.Title className="text-lg font-semibold">{title}</D.Title>
              {description ? <D.Description className="text-sm text-muted-foreground">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={busy}
              className="-mr-2 -mt-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              data-sheet-close
            >
              <X className="size-5" aria-hidden />
              <span className="sr-only">Close</span>
            </button>
          </div>
          <form
            ref={body}
            id={formId}
            noValidate
            onSubmit={(e) => {
              // A form inside a picker window (e.g. quick-add customer) is portalled, but React still
              // bubbles its submit here: only this form's own submit creates.
              if (e.target !== e.currentTarget) return;
              onSubmit(e);
            }}
            className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 py-4"
            data-form-body
          >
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
            {confirming ? (
              <div role="alertdialog" aria-labelledby={`${formId}-discard`} className="flex flex-wrap items-center justify-end gap-2" data-discard-confirm>
                <p id={`${formId}-discard`} className="w-full text-sm font-medium md:mr-auto md:w-auto">
                  Discard what you&apos;ve entered?
                </p>
                <Button type="button" variant="outline" autoFocus onClick={() => setConfirming(false)} className="max-md:flex-1">
                  Keep editing
                </Button>
                <Button type="button" variant="destructive" onClick={onClose} className="max-md:flex-1" data-discard>
                  Discard
                </Button>
              </div>
            ) : (
              <>
                {error && (
                  <p className="mb-2 flex items-start gap-2 text-sm text-destructive" role="alert" data-form-error>
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
                  </p>
                )}
                {/* The form attribute ties the buttons to the form above (they sit outside it so they stay put). */}
                <SheetContext.Provider value={{ formId, requestClose, busy }}>
                  <div className="flex flex-nowrap items-center justify-end gap-2 [&>*]:max-md:min-w-0 [&>*]:max-md:flex-1" data-footer-row>
                    {footer}
                  </div>
                </SheetContext.Provider>
              </>
            )}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** The id of the FormSheet's form, for a submit button in its footer: <Button type="submit" form={useFormId()}>. */
export const useFormId = () => React.useContext(SheetContext)?.formId;

/** Cancel in the footer: asks first when something has been entered. */
export function SheetCancel({ children = "Cancel" }: { children?: React.ReactNode }) {
  const ctx = React.useContext(SheetContext);
  return (
    <Button type="button" variant="outline" onClick={ctx?.requestClose} disabled={ctx?.busy} data-sheet-cancel>
      {children}
    </Button>
  );
}

/** The footer's submit button (it sits outside the form, tied to it by id). */
export function SheetSubmit({
  children,
  disabled,
  busy,
  variant,
  onClick,
  className,
  ...rest
}: { children: React.ReactNode; disabled?: boolean; busy?: boolean; variant?: "default" | "outline"; onClick?: () => void; className?: string } & { [k: `data-${string}`]: string | boolean | undefined } & { "aria-label"?: string }) {
  const form = useFormId();
  return (
    <Button type="submit" form={form} disabled={disabled || busy} variant={variant} onClick={onClick} className={className} {...rest}>
      {busy && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </Button>
  );
}

/** While a form's page loads: the same frame with grey shapes, so it doesn't look stuck. */
export function FormSheetSkeleton({ title, size = "md" }: { title: string; size?: "md" | "lg" }) {
  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40" aria-hidden />
      <div role="status" aria-live="polite" className={cn(FRAME, size === "lg" ? "md:max-w-3xl" : "md:max-w-xl")} data-form-skeleton>
        <span className="sr-only">Opening {title}…</span>
        <div className="flex items-center gap-3 border-b px-5 pb-3 pt-5">
          <span className="min-w-0 flex-1 text-lg font-semibold">{title}</span>
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
        </div>
        <div className="grid gap-4 px-5 py-4" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="grid gap-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-11" />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 border-t px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3" aria-hidden>
          <Skeleton className="h-11 w-24" />
          <Skeleton className="h-11 w-32" />
        </div>
      </div>
    </>
  );
}
