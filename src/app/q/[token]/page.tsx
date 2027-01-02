import { CalendarClock, CheckCircle2, Download, FileText, Link2Off, MessageSquareText, Paperclip, ThumbsDown } from "lucide-react";
import type { Metadata } from "next";
import { QuoteAnswerPanel } from "@/components/crm/quote-answer-panel";
import type { LinkRespond } from "@/lib/quote-answer";
import { isStaffViewer, openQuoteLink } from "@/lib/quote-link";
import { ATTACHMENT_KIND_LABEL, type CustomerOption } from "@/lib/quote-send";
import { MILESTONE_TRIGGER_LABEL, money, type MilestoneTrigger } from "@/lib/quotes";

export const dynamic = "force-dynamic";

const dmy = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const size = (b: number | null) => (b === null ? "" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const q = await openQuoteLink(token, !(await isStaffViewer()));
  return {
    title: q && q !== "limited" ? (q.withdrawn ? `Quotation ${q.ref} withdrawn` : `Quotation ${q.doc.quote.ref} rev ${q.doc.revision.rev}`) : "Link not available",
    robots: { index: false, follow: false, nocache: true },
    referrer: "no-referrer",
  };
}

function Unavailable({ limited }: { limited?: boolean }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/orion-logo.png" alt="Orion Group" className="h-10 w-auto" />
      <Link2Off className="size-12 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-bold">{limited ? "Please try again in a few minutes" : "This link isn't available"}</h1>
      <p className="max-w-md text-muted-foreground">
        {limited ? "This link was opened many times in a short while." : "It may have been replaced or turned off. Please ask your Orion Group contact for a new link."}
      </p>
    </main>
  );
}

function Withdrawn({ ref_, rev, title }: { ref_: string; rev: string; title: string }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/orion-logo.png" alt="Orion Group" className="h-10 w-auto" />
      <Link2Off className="size-12 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-bold">This quotation was withdrawn</h1>
      <p className="max-w-md text-muted-foreground">
        Quotation {ref_} rev {rev} ({title}) is no longer on offer. Please ask your Orion Group contact if you&apos;d like an updated one.
      </p>
    </main>
  );
}

const dmyTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Malta", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** What the client answered already (0082). */
function Answered({ last }: { last: NonNullable<LinkRespond["last"]> }) {
  const tone = last.kind === "accepted" ? "border-emerald-300 bg-emerald-50 text-emerald-950" : last.kind === "declined" ? "border-slate-300 bg-slate-50" : "border-sky-300 bg-sky-50 text-sky-950";
  const Icon = last.kind === "accepted" ? CheckCircle2 : last.kind === "declined" ? ThumbsDown : MessageSquareText;
  return (
    <section className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${tone}`} data-answered={last.kind}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="font-semibold">
          {last.kind === "accepted" ? "Accepted" : last.kind === "declined" ? "Declined" : "Changes requested"} by {last.name} on {dmyTime(last.at)}
        </p>
        {last.kind === "accepted" && last.options.length > 0 && (
          <p className="mt-1">
            {last.options.join(" + ")}
            {last.sell_incl !== null && <> · total incl. VAT <span className="font-semibold tabular-nums">{money(last.sell_incl)}</span></>}
          </p>
        )}
        {last.message && <p className="mt-1 whitespace-pre-line">“{last.message}”</p>}
        {last.kind === "accepted" && <p className="mt-1 text-xs">Thank you — we&apos;ll be in touch to confirm the next steps.</p>}
      </div>
    </section>
  );
}

function Option({ o, display, many }: { o: CustomerOption; display: string; many: boolean }) {
  const title = o.kind === "base" ? (many ? (/^base$/i.test(o.label.trim()) ? "Base price" : `${o.label} (base price)`) : "Price") : `${o.kind === "optional" ? "Optional add-on" : "Alternative"}: ${o.label}`;
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-primary">{title}</h2>
      {o.kind === "optional" && <p className="text-sm text-muted-foreground">Priced on top of the base, if you choose it.</p>}
      {o.kind === "alternative" && <p className="text-sm text-muted-foreground">Instead of the base, if you choose it.</p>}
      <div className="mt-3 space-y-4">
        {o.sections.map((s, i) => (
          <div key={i}>
            <div className="flex items-baseline justify-between gap-3 border-b pb-1">
              <h3 className="font-semibold">{s.title}</h3>
              {display !== "lump_sum" && s.subtotal !== null && <span className="shrink-0 font-semibold tabular-nums">{money(s.subtotal)}</span>}
            </div>
            {s.description && <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{s.description}</p>}
            <ul className="mt-1 divide-y text-sm">
              {s.lines.map((l, j) =>
                l.kind === "note" ? (
                  <li key={j} className="py-2 italic text-muted-foreground">
                    {l.description}
                  </li>
                ) : (
                  <li key={j} className="flex items-start justify-between gap-3 py-2">
                    <span className="min-w-0">
                      {l.description}
                      {l.kind === "provisional_sum" && <span className="text-muted-foreground"> (provisional sum)</span>}
                      <span className="block text-xs text-muted-foreground">
                        {[l.qty !== undefined ? `${l.qty} ${l.unit ?? ""}`.trim() : null, l.unit_price !== undefined ? `at ${money(l.unit_price)}` : null, l.discount_pct ? `less ${l.discount_pct}%` : null, l.vat ? `VAT ${l.vat}` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {l.total !== undefined && <span className="shrink-0 tabular-nums">{money(l.total)}</span>}
                  </li>
                ),
              )}
            </ul>
          </div>
        ))}
      </div>
      <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
        <div className="flex justify-between gap-4 font-semibold">
          <dt>Total excl. VAT</dt>
          <dd className="tabular-nums">{money(o.sell_excl)}</dd>
        </div>
        {o.vat.map((v, i) => (
          <div key={i} className="flex justify-between gap-4 text-muted-foreground">
            <dt>{v.kind === "standard" || v.kind === "reduced" ? `VAT ${v.rate}% on ${money(v.base)}` : `${v.kind === "reverse_charge" ? "Reverse charge" : v.kind === "exempt" ? "Exempt" : "Zero-rated"} on ${money(v.base)}`}</dt>
            <dd className="tabular-nums">{money(v.vat)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t pt-1 text-base font-bold">
          <dt>Total incl. VAT</dt>
          <dd className="tabular-nums">{money(o.sell_incl)}</dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * A client's quote link (Prompt 25B; answering it online, 25C). No sign-in: the 48-character token is checked by the database, which
 * returns only the customer version exactly as sent (no costs, margins or suppliers). Not indexed, not cached.
 */
export default async function QuoteLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const q = await openQuoteLink(token, !(await isStaffViewer()));
  if (!q || q === "limited") return <Unavailable limited={q === "limited"} />;
  if (q.withdrawn) return <Withdrawn ref_={q.ref} rev={q.rev} title={q.title} />;
  const { doc } = q;
  const respond = q.respond;
  const c = doc.company;
  const r = doc.revision;
  const texts = [
    ["Scope of works", r.scope],
    ["Exclusions", r.exclusions],
    ["Assumptions", r.assumptions],
    ["Terms and conditions", r.terms],
  ] as const;
  return (
    <main className={`min-h-dvh bg-muted/40 ${respond?.open ? "pb-28 md:pb-16" : "pb-16"}`}>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/orion-logo.png" alt={c.trading_name || c.registered_name || "Orion Group"} className="h-8 w-auto" />
          <a href={`/q/${token}/pdf`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
            <Download className="size-4" aria-hidden /> Download PDF
          </a>
        </div>
      </header>
      <div className="mx-auto max-w-3xl space-y-4 px-4 pt-6">
        {q.replaced_by && (
          <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            There is a newer version of this quotation (rev {q.replaced_by}). Please check with your Orion Group contact which one applies.
          </p>
        )}
        {q.expired && (
          <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden /> This quotation was valid until {dmy(q.valid_until)}. Please ask us to confirm or update it.
          </p>
        )}
        {respond?.last && <Answered last={respond.last} />}
        <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
          <p className="text-sm font-semibold text-primary">
            Quotation {doc.quote.ref} rev {r.rev}
          </p>
          <h1 className="mt-1 text-2xl font-bold">{doc.quote.title}</h1>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Date</dt>
            <dd>{dmy(q.sent_at)}</dd>
            <dt className="text-muted-foreground">Valid until</dt>
            <dd>{dmy(q.valid_until)}</dd>
            {doc.client?.name && (
              <>
                <dt className="text-muted-foreground">For</dt>
                <dd>{doc.client.name}</dd>
              </>
            )}
            {doc.client?.site && (
              <>
                <dt className="text-muted-foreground">Site</dt>
                <dd>{[doc.client.site.name, doc.client.site.address].filter(Boolean).join(", ")}</dd>
              </>
            )}
          </dl>
          {r.intro && <p className="mt-4 whitespace-pre-line">{r.intro}</p>}
        </section>
        {doc.options.map((o, i) => (
          <Option key={i} o={o} display={r.price_display} many={doc.options.length > 1} />
        ))}
        {(doc.milestones.length > 0 || r.payment_terms || r.deposit_pct) && (
          <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-primary">Payment</h2>
            {doc.milestones.length > 0 && (
              <ul className="mt-2 divide-y text-sm">
                {doc.milestones.map((m, i) => (
                  <li key={i} className="flex justify-between gap-3 py-2">
                    <span>
                      {m.label}
                      <span className="block text-xs text-muted-foreground">{m.trigger === "on_date" ? dmy(m.due_date) : (MILESTONE_TRIGGER_LABEL[m.trigger as MilestoneTrigger] ?? m.trigger)}</span>
                    </span>
                    <span className="tabular-nums">{m.pct}%</span>
                  </li>
                ))}
              </ul>
            )}
            {r.deposit_pct ? <p className="mt-2 text-sm">Deposit: {r.deposit_pct}% on acceptance.</p> : null}
            {r.payment_terms && <p className="mt-2 whitespace-pre-line text-sm">{r.payment_terms}</p>}
          </section>
        )}
        {texts.map(([title, body]) =>
          body ? (
            <section key={title} className="rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
              <h2 className="text-lg font-semibold text-primary">{title}</h2>
              <p className="mt-2 whitespace-pre-line text-sm">{body}</p>
            </section>
          ) : null,
        )}
        {respond && (
          <QuoteAnswerPanel
            token={token}
            respond={respond}
            options={doc.options.map((o) => ({ label: o.label, kind: o.kind, sell_excl: o.sell_excl, vat_total: o.vat_total, sell_incl: o.sell_incl }))}
          />
        )}
        <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
          <h2 className="text-lg font-semibold text-primary">Documents</h2>
          <ul className="mt-2 divide-y">
            <li>
              <a href={`/q/${token}/pdf`} className="flex min-h-11 items-center gap-3 py-2 text-sm font-medium text-primary">
                <FileText className="size-5 shrink-0" aria-hidden /> Quotation {doc.quote.ref} rev {r.rev} (PDF)
              </a>
            </li>
            {q.files.map((f) => (
              <li key={f.id}>
                <a href={`/q/${token}/files/${f.id}`} className="flex min-h-11 items-center gap-3 py-2 text-sm">
                  <Paperclip className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium text-primary">{f.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {ATTACHMENT_KIND_LABEL[f.kind as keyof typeof ATTACHMENT_KIND_LABEL] ?? f.kind} {size(f.size)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
        <footer className="px-1 text-center text-xs text-muted-foreground">
          {[c.registered_name, c.vat_number ? `VAT ${c.vat_number}` : null, c.phone, c.email].filter(Boolean).join(" · ")}
          <p className="mt-1">
            {respond ? "Questions? Reply to the email or message this quotation came with." : "To accept this quotation or ask a question, reply to the email or message it came with."}
          </p>
        </footer>
      </div>
    </main>
  );
}
