// Prompt 25C: the client answers a quote on their link. Pure helpers, used by the page, the server and tests.
import type { CustomerDoc } from "@/lib/quote-send";

export type AnswerKind = "accepted" | "declined" | "changes_requested";
export const ANSWER_KINDS = ["accepted", "declined", "changes_requested"] as const;

/** What the client pressed. */
export const ANSWER_ACTION: Record<AnswerKind, string> = { accepted: "Accept", declined: "Decline", changes_requested: "Ask for changes" };
/** How staff see it (status chips, the panel). */
export const ANSWER_LABEL: Record<AnswerKind, string> = { accepted: "Accepted", declined: "Declined", changes_requested: "Changes requested" };

/** The answer part of quote_link_open (0082). Missing before 0082: the page then says "reply to the email". */
export type LinkRespond = {
  open: boolean;
  why: string | null;
  emails: string[]; // masked, e.g. j•••o@acme.test — the server refers to them by position
  last: { kind: AnswerKind; at: string; name: string; options: string[]; sell_excl: number | null; vat_total: number | null; sell_incl: number | null; message: string | null } | null;
};

/** One answer as staff see it (quote_responses_for): amounts only with pricing.view, IP / browser only for editors. */
export type QuoteAnswer = {
  id: string;
  revision_id: string;
  rev: string;
  kind: AnswerKind;
  at: string;
  name: string;
  email: string;
  message?: string;
  options: { index: number; label: string; kind: string; sell_excl?: number; vat_total?: number; sell_incl?: number }[];
  sell_excl?: number;
  vat_total?: number;
  sell_incl?: number;
  pdf_sha256: string;
  content_hash: string;
  ip?: string;
  user_agent?: string;
};

type Opt = CustomerDoc["options"][number];
const isMain = (o: Opt) => o.kind === "base" || o.kind === "alternative";

/** Where the client starts: the base price (or the first main option), no add-ons. */
export function defaultSelection(options: Opt[]): number[] {
  const base = options.findIndex((o) => o.kind === "base");
  const main = base >= 0 ? base : options.findIndex(isMain);
  return main >= 0 ? [main] : options.length ? [0] : [];
}

/** Choosing a main option replaces the other main one; an add-on toggles. */
export function toggleOption(options: Opt[], selected: number[], index: number): number[] {
  const o = options[index];
  if (!o) return selected;
  if (isMain(o)) return [index, ...selected.filter((i) => options[i] && !isMain(options[i]))].sort((a, b) => a - b);
  return selected.includes(index) ? selected.filter((i) => i !== index) : [...selected, index].sort((a, b) => a - b);
}

const cents = (n: number) => Math.round(n * 100);
/** The totals of what's chosen — the same sums the database keeps when they accept. */
export function selectionTotals(options: Opt[], selected: number[]) {
  let excl = 0;
  let vat = 0;
  let incl = 0;
  for (const i of new Set(selected)) {
    const o = options[i];
    if (!o) continue;
    excl += cents(o.sell_excl);
    vat += cents(o.vat_total);
    incl += cents(o.sell_incl);
  }
  return { sell_excl: excl / 100, vat_total: vat / 100, sell_incl: incl / 100 };
}

/** What's wrong with the choice for this answer ("" = fine). */
export function selectionProblem(options: Opt[], selected: number[], kind: AnswerKind): string {
  const mains = selected.filter((i) => options[i] && isMain(options[i])).length;
  if (mains > 1) return "Choose one main option (the base price or one alternative)";
  if (kind === "accepted" && options.some(isMain) && mains === 0) return "Choose the base price or an alternative to accept";
  if (kind === "accepted" && selected.length === 0) return "Choose what you accept";
  return "";
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The email with the code. Nothing else in it — no link, no prices — so it's useless to anyone else. */
export function answerCodeEmail(p: { ref: string; rev: string; title: string; code: string; kind: AnswerKind }) {
  const what = p.kind === "accepted" ? "accept" : p.kind === "declined" ? "decline" : "ask for changes to";
  const subject = `Your code: ${p.code} — quotation ${p.ref} rev ${p.rev}`;
  const text = `Your code to ${what} quotation ${p.ref} rev ${p.rev} (${p.title}) is ${p.code}.\n\nIt works for 15 minutes. If you didn't ask for it, ignore this email — nothing happens without the code.`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px"><tr><td style="padding:24px">
<p style="margin:0 0 12px;line-height:1.5">Your code to ${what} quotation ${escHtml(p.ref)} rev ${escHtml(p.rev)} (${escHtml(p.title)}):</p>
<p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:6px">${escHtml(p.code)}</p>
<p style="margin:0;color:#64748b;font-size:13px">It works for 15 minutes. If you didn't ask for it, ignore this email — nothing happens without the code.</p>
</td></tr></table></body></html>`;
  return { subject, text, html };
}

/** A short, readable description of the browser for the record's display ("Safari on iPhone"). */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return "Unknown browser";
  const os = /iPhone|iPad/.test(ua) ? (/iPad/.test(ua) ? "iPad" : "iPhone") : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return os ? `${br} on ${os}` : br;
}
