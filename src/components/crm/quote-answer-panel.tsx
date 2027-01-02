"use client";

import { Check, CheckCircle2, Loader2, MailCheck, MessageSquareText, ThumbsDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { confirmAnswer, requestAnswerCode, type AnswerDone } from "@/app/q/[token]/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { defaultSelection, selectionProblem, selectionTotals, toggleOption, type AnswerKind, type LinkRespond } from "@/lib/quote-answer";
import { money } from "@/lib/quotes";
import { cn } from "@/lib/utils";

/** Only what the choice needs: the option's name, kind and totals (the customer version — never a cost). */
export type AnswerOption = { label: string; kind: "base" | "alternative" | "optional"; sell_excl: number; vat_total: number; sell_incl: number };

const CONFIRM_LABEL: Record<AnswerKind, string> = { accepted: "Confirm acceptance", declined: "Confirm and decline", changes_requested: "Send my request" };

const optionTitle = (o: AnswerOption, many: boolean) =>
  o.kind === "base" ? (many ? (/^base$/i.test(o.label.trim()) ? "Base price" : `${o.label} (base price)`) : "The quotation") : o.kind === "optional" ? `Add-on: ${o.label}` : `Alternative: ${o.label}`;

/**
 * The client's answer on their quote link (Prompt 25C): choose the options (live totals), then Accept, Ask for
 * changes or Decline with their name and a 6-digit code emailed to an address the quote was sent to.
 */
export function QuoteAnswerPanel({ token, options, respond }: { token: string; options: AnswerOption[]; respond: LinkRespond }) {
  const [selected, setSelected] = useState<number[]>(() => defaultSelection(options as never));
  const [kind, setKind] = useState<AnswerKind | null>(null);
  const totals = useMemo(() => selectionTotals(options as never, selected), [options, selected]);
  const many = options.length > 1;
  const acceptProblem = selectionProblem(options as never, selected, "accepted");
  const mains = options.filter((o) => o.kind !== "optional").length;

  if (!respond.open) {
    return respond.why && !respond.last ? (
      <section id="answer" className="rounded-2xl border bg-card p-4 text-sm shadow-sm sm:p-6">
        <h2 className="text-lg font-semibold text-primary">Your answer</h2>
        <p className="mt-2 text-muted-foreground">{respond.why}.</p>
      </section>
    ) : null;
  }

  return (
    <>
      <section id="answer" className="scroll-mt-4 rounded-2xl border-2 border-primary/30 bg-card p-4 shadow-sm sm:p-6" data-answer-panel>
        <h2 className="text-lg font-semibold text-primary">Your answer</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {many ? "Choose what you'd like — the total updates as you go. Then accept, ask for changes or decline." : "Accept the quotation, ask for changes or decline it."}
        </p>
        {many && (
          <fieldset className="mt-3 space-y-2">
            <legend className="sr-only">Options</legend>
            {options.map((o, i) => {
              const on = selected.includes(i);
              const radio = o.kind !== "optional";
              return (
                <label
                  key={i}
                  className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2", on ? "border-primary bg-primary/5" : "border-border")}
                  data-option={i}
                >
                  <input
                    type={radio ? "radio" : "checkbox"}
                    name={radio ? "main-option" : `addon-${i}`}
                    checked={on}
                    onChange={() => setSelected((s) => toggleOption(options as never, s, i))}
                    className="size-5 shrink-0 accent-[var(--color-primary)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{optionTitle(o, many)}</span>
                    <span className="block text-xs text-muted-foreground">{radio ? (mains > 1 ? "Choose one" : "Included") : "Optional — on top"}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">{money(o.sell_excl)}</span>
                </label>
              );
            })}
          </fieldset>
        )}
        <dl className="mt-4 space-y-1 rounded-xl bg-muted/60 p-3 text-sm" aria-live="polite" data-answer-totals>
          <div className="flex justify-between gap-4">
            <dt>Total excl. VAT</dt>
            <dd className="tabular-nums">{money(totals.sell_excl)}</dd>
          </div>
          <div className="flex justify-between gap-4 text-muted-foreground">
            <dt>VAT</dt>
            <dd className="tabular-nums">{money(totals.vat_total)}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t pt-1 text-base font-bold">
            <dt>Total incl. VAT</dt>
            <dd className="tabular-nums" data-total-incl>
              {money(totals.sell_incl)}
            </dd>
          </div>
        </dl>
        {acceptProblem && <p className="mt-2 text-sm text-amber-800">{acceptProblem}.</p>}
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Button className="h-11" disabled={!!acceptProblem} onClick={() => setKind("accepted")} data-answer="accepted">
            <Check aria-hidden /> Accept
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setKind("changes_requested")} data-answer="changes_requested">
            <MessageSquareText aria-hidden /> Ask for changes
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setKind("declined")} data-answer="declined">
            <ThumbsDown aria-hidden /> Decline
          </Button>
        </div>
        {respond.last?.kind === "changes_requested" && (
          <p className="mt-3 text-xs text-muted-foreground">You asked for changes earlier — you can still accept or decline this version.</p>
        )}
      </section>
      {/* Phones: the total and Accept stay in reach while reading. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden" data-answer-bar>
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <span className="min-w-0 text-sm">
            <span className="block text-xs text-muted-foreground">Total incl. VAT</span>
            <span className="font-bold tabular-nums">{money(totals.sell_incl)}</span>
          </span>
          <a href="#answer" className="inline-flex h-11 shrink-0 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
            Answer
          </a>
        </div>
      </div>
      {kind && (
        <AnswerDialog
          token={token}
          kind={kind}
          emails={respond.emails}
          chosen={selected.map((i) => optionTitle(options[i], many))}
          options={selected}
          totalIncl={totals.sell_incl}
          onClose={() => setKind(null)}
        />
      )}
    </>
  );
}

function AnswerDialog({
  token,
  kind,
  emails,
  chosen,
  options,
  totalIncl,
  onClose,
}: {
  token: string;
  kind: AnswerKind;
  emails: string[];
  chosen: string[];
  options: number[];
  totalIncl: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"details" | "code" | "done">("details");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("0");
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [codeId, setCodeId] = useState("");
  const [masked, setMasked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<AnswerDone | null>(null);

  async function askCode() {
    setBusy(true);
    setError("");
    const r = await requestAnswerCode({ token, kind, options: kind === "declined" ? [] : options, name, email: Number(email), message });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setCodeId(r.data.codeId);
    setMasked(r.data.masked);
    setCode("");
    setStep("code");
  }
  async function confirm() {
    setBusy(true);
    setError("");
    const r = await confirmAnswer({ token, codeId, code });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      if (r.again) setStep("details");
      return;
    }
    setDone(r.data);
    setStep("done");
  }
  const close = () => {
    if (step === "done") router.refresh();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent
        title={step === "done" ? "Thank you" : kind === "accepted" ? "Accept the quotation" : kind === "declined" ? "Decline the quotation" : "Ask for changes"}
        description={step === "details" ? "To make sure it's you, we'll email you a 6-digit code." : undefined}
        data-answer-dialog={step}
      >
        {step === "details" && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void askCode();
            }}
          >
            {kind === "accepted" && (
              <div className="rounded-xl bg-muted/60 p-3 text-sm">
                <p className="font-medium">{chosen.join(" + ")}</p>
                <p className="mt-1">
                  Total incl. VAT <span className="font-bold tabular-nums">{money(totalIncl)}</span>
                </p>
              </div>
            )}
            <FormField id="ans-name" label="Your full name">
              <Input value={name} onChange={(e) => setName(e.target.value.slice(0, 120))} autoComplete="name" className="h-11 text-base md:text-sm" required />
            </FormField>
            {emails.length > 1 ? (
              <FormField id="ans-email" label="Email the code to">
                <NativeSelect value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 text-base md:text-sm">
                  {emails.map((m, i) => (
                    <option key={i} value={String(i)}>
                      {m}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            ) : (
              <p className="text-sm">
                We&apos;ll email the code to <span className="font-medium">{emails[0]}</span>, the address this quotation was sent to.
              </p>
            )}
            <FormField
              id="ans-message"
              label={kind === "changes_requested" ? "What would you like changed?" : kind === "declined" ? "Why not? (optional — it helps us)" : "Anything to add? (optional)"}
            >
              <Textarea value={message} onChange={(e) => setMessage(e.target.value.slice(0, 2000))} rows={kind === "changes_requested" ? 4 : 2} className="text-base md:text-sm" />
            </FormField>
            {kind === "accepted" && (
              <p className="text-xs text-muted-foreground">
                By accepting you agree to this quotation as sent, with its terms, exclusions and payment schedule. Typing your name and the code records your
                acceptance.
              </p>
            )}
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" className="h-11 w-full sm:w-auto" onClick={close} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" className="h-11 w-full sm:w-auto" disabled={busy || name.trim().length < 2 || (kind === "changes_requested" && message.trim().length < 3)} data-ask-code>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <MailCheck aria-hidden />} Email me a code
              </Button>
            </div>
          </form>
        )}
        {step === "code" && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void confirm();
            }}
          >
            <p className="text-sm">
              We sent a 6-digit code to <span className="font-medium">{masked}</span>. It works for 15 minutes.
            </p>
            <FormField id="ans-code" label="Code">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                className="h-11 text-center text-2xl tracking-[0.4em] tabular-nums"
                autoFocus
              />
            </FormField>
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Button type="button" variant="ghost" className="h-11 w-full sm:w-auto" onClick={() => void askCode()} disabled={busy}>
                Send a new code
              </Button>
              <Button type="submit" className="h-11 w-full sm:w-auto" disabled={busy || code.length !== 6} data-confirm-answer>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} {CONFIRM_LABEL[kind]}
              </Button>
            </div>
          </form>
        )}
        {step === "done" && done && (
          <div className="grid gap-3" data-answer-done={done.kind}>
            <p className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden />
              <span>
                {done.kind === "accepted"
                  ? `You accepted ${done.ref}${done.options.length ? ` (${done.options.join(" + ")})` : ""}. We'll be in touch to confirm the next steps.`
                  : done.kind === "declined"
                    ? `You declined ${done.ref}. Thank you for letting us know.`
                    : `We've passed your request for changes to ${done.ref} to our team. We'll send you an updated quotation.`}
              </span>
            </p>
            <p className="text-xs text-muted-foreground">Recorded for {done.name} (code sent to {done.email}).</p>
            <div className="flex justify-end">
              <Button className="h-11" onClick={close} data-answer-close>
                Done
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
