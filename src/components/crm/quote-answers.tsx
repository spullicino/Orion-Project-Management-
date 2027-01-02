"use client";

import { CheckCircle2, ChevronDown, MessageSquareText, ThumbsDown } from "lucide-react";
import { maltaWhen } from "@/lib/crm";
import { ANSWER_LABEL, deviceLabel, type QuoteAnswer } from "@/lib/quote-answer";
import { money } from "@/lib/quotes";
import { cn } from "@/lib/utils";

/**
 * What the client answered on their link (Prompt 25C), newest first. The amounts show only for people who may
 * see prices, and the IP address / browser only for people who may change the quote (the database decides).
 */
export function QuoteAnswers({
  answers,
  quoteId,
  oppId,
  winSlot,
  won = false,
}: {
  answers: QuoteAnswer[] | null;
  quoteId: string;
  oppId: string;
  /** 25D: Confirm win & convert (when it can be used here). */
  winSlot?: React.ReactNode;
  /** 25D: already converted — the contract is shown below. */
  won?: boolean;
}) {
  if (!answers || answers.length === 0) return null;
  const [latest, ...older] = answers;
  return (
    <section aria-label="The client's answer" className="mb-4 grid gap-2" data-answers={latest.kind}>
      <Answer a={latest} first oppId={oppId} quoteId={quoteId} winSlot={winSlot} won={won} />
      {older.length > 0 && (
        <details className="group rounded-xl border bg-card px-3 text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-medium">
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden /> Earlier answers ({older.length})
          </summary>
          <div className="grid gap-2 pb-3">
            {older.map((a) => (
              <Answer key={a.id} a={a} oppId={oppId} quoteId={quoteId} />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

function Answer({ a, first, oppId, winSlot, won }: { a: QuoteAnswer; first?: boolean; oppId: string; quoteId: string; winSlot?: React.ReactNode; won?: boolean }) {
  const Icon = a.kind === "accepted" ? CheckCircle2 : a.kind === "declined" ? ThumbsDown : MessageSquareText;
  return (
    <div
      className={cn(
        "rounded-2xl border p-4 text-sm",
        first ? (a.kind === "accepted" ? "border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30" : a.kind === "declined" ? "border-slate-300 bg-slate-50 dark:bg-slate-900" : "border-violet-300 bg-violet-50/70 dark:bg-violet-950/30") : "bg-card",
      )}
      data-answer={a.kind}
    >
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        <Icon className="size-4" aria-hidden /> {ANSWER_LABEL[a.kind]} by the client — rev {a.rev}
      </p>
      <p className="mt-1">
        {a.name} ({a.email}) · {maltaWhen(a.at)}
      </p>
      {a.options.length > 0 && (
        <p className="mt-1">
          {a.kind === "accepted" ? "Accepted: " : "Looking at: "}
          {a.options.map((o) => o.label).join(" + ")}
          {a.sell_excl !== undefined && (
            <>
              {" "}
              · <span className="font-semibold tabular-nums">{money(a.sell_excl)}</span> excl. VAT ({money(a.sell_incl)} incl.)
            </>
          )}
        </p>
      )}
      {a.message && <p className="mt-2 whitespace-pre-line rounded-lg bg-background/70 p-2">“{a.message}”</p>}
      {first && (
        <p className="mt-2 text-muted-foreground">
          {a.kind === "accepted" && won && "Won and converted — the contract, milestones and variations are below."}
          {a.kind === "accepted" && !won && winSlot && (
            <span className="flex flex-wrap items-center gap-2">
              <span>Next: confirm with the client, then</span>
              {winSlot}
            </span>
          )}
          {a.kind === "accepted" && !won && !winSlot && (
            <>
              Next: confirm with the client, then{" "}
              <a className="font-medium text-primary underline" href={`/crm/opportunities/${oppId}`}>
                mark the opportunity won and convert it
              </a>
              . An accepted quote can&apos;t get a new revision.
            </>
          )}
          {a.kind === "changes_requested" && "Next: make a new revision with the changes and send it. The client can still accept this one meanwhile."}
          {a.kind === "declined" && (
            <>
              Next: ask why, revise it, or{" "}
              <a className="font-medium text-primary underline" href={`/crm/opportunities/${oppId}?close=lost`} data-mark-lost>
                mark the opportunity lost
              </a>
              .
            </>
          )}
        </p>
      )}
      <details className="mt-2 text-xs text-muted-foreground">
        <summary className="inline-flex min-h-11 cursor-pointer items-center">How it was confirmed</summary>
        <ul className="grid gap-0.5 pb-1">
          <li>Name typed by the client, confirmed with a 6-digit code emailed to {a.email}.</li>
          <li>PDF as sent: SHA-256 {a.pdf_sha256.slice(0, 16)}…</li>
          {a.ip && <li>From {a.ip} · {deviceLabel(a.user_agent)}</li>}
          <li>Kept for good — it can&apos;t be changed or deleted.</li>
        </ul>
      </details>
    </div>
  );
}
