import { euro } from "@/lib/opportunities";
import {
  CLARIFICATION_LABEL,
  EXPORT_HEAD,
  EXPORT_PRICING_HEAD,
  exportCells,
  exportTime,
  OUTCOME_REASON_LABEL,
  SOURCE_LABEL,
  TENDER_STATUS_LABEL,
  tenderRef,
  type Clarification,
  type ExportTender,
} from "@/lib/tenders";

/** What one tender's PDF shows. Each part is only there if this person may see it (the route decides). */
export type TenderPdfDetail = {
  clarifications: Pick<Clarification, "number" | "question" | "answer" | "status" | "deadline">[];
  checklist: { title: string; required: boolean; done_at: string | null }[] | null;
  lessons: string | null;
};

const ink: [number, number, number] = [15, 23, 42];
const grey: [number, number, number] = [100, 116, 139];

async function newDoc(landscape: boolean) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: landscape ? "landscape" : "portrait" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const state = { y: M };
  const write = (s: string, size: number, o: { bold?: boolean; color?: [number, number, number]; x?: number; maxW?: number } = {}) => {
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...(o.color ?? ink));
    const lines = doc.splitTextToSize(s || "—", o.maxW ?? W - M * 2) as string[];
    for (const line of lines) {
      if (state.y + size * 1.3 > H - M) {
        doc.addPage();
        state.y = M;
      }
      doc.text(line, o.x ?? M, state.y + size);
      state.y += size * 1.3;
    }
  };
  const gap = (h: number) => {
    state.y += h;
  };
  const footer = (label: string) => {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...grey);
      doc.text(`${label} · page ${i} of ${pages}`, M, H - 20);
    }
  };
  return { doc, W, H, M, state, write, gap, footer };
}

/** One tender on A4: what it is, its deadlines and, where allowed, clarifications, checklist, submission, outcome, pricing. */
export async function tenderPdf(t: ExportTender, withPricing: boolean, detail: TenderPdfDetail, exportedBy: string): Promise<ArrayBuffer> {
  const { doc, write, gap, footer } = await newDoc(false);
  write(`${tenderRef(t.number)} · ${t.reference}`, 10, { color: grey });
  write(t.title, 16, { bold: true });
  gap(6);
  const rows: [string, string][] = [
    ["Status", TENDER_STATUS_LABEL[t.status] ?? t.status],
    ["Source", SOURCE_LABEL[t.source] ?? t.source],
    ["Authority", t.authority ?? "—"],
    ["Category", t.category ?? "—"],
    ["Published estimate", t.published_estimate != null ? `${euro(t.published_estimate)} excl. VAT (from the notice)` : "—"],
    ["Clarifications close", exportTime(t.clarification_deadline) || "—"],
    ["Submission deadline", exportTime(t.submission_deadline) || "—"],
    ["Owner", t.owner ?? "—"],
  ];
  if (t.cancelled_at) rows.push(["Cancelled", exportTime(t.cancelled_at)]);
  if (t.submission?.submitted_at) rows.push(["Submitted", `${exportTime(t.submission.submitted_at)} · receipt ${t.submission.receipt_reference ?? ""}`]);
  if (t.outcome) {
    const o = t.outcome;
    rows.push(["Outcome", `${TENDER_STATUS_LABEL[o.outcome as "won"] ?? o.outcome} · ${OUTCOME_REASON_LABEL[o.outcome]?.[o.reason] ?? o.reason}`]);
    if (o.competitor) rows.push([o.outcome === "won" ? "Runner-up" : "Won by", o.competitor]);
    if (o.winning_price != null && o.winning_price !== "") rows.push(["Winning price", `${euro(o.winning_price)} excl. VAT`]);
  }
  if (withPricing && t.pricing) {
    rows.push(["Our bid", t.pricing.bid_price != null ? `${euro(t.pricing.bid_price)} excl. VAT` : "—"]);
    rows.push(["Cost", t.pricing.cost != null ? euro(t.pricing.cost) : "—"]);
    rows.push(["Margin", t.pricing.margin != null ? euro(t.pricing.margin) : "—"]);
  }
  for (const [k, v] of rows) {
    write(k.toUpperCase(), 7.5, { color: grey, bold: true });
    write(v, 10);
    gap(3);
  }
  if (detail.lessons) {
    gap(6);
    write("Lessons learned", 12, { bold: true });
    write(detail.lessons, 10);
  }
  if (detail.checklist?.length) {
    gap(8);
    write("Submission checklist", 12, { bold: true });
    for (const i of detail.checklist) write(`${i.done_at ? "[x]" : "[  ]"} ${i.title}${i.required ? "" : " (optional)"}`, 10);
  }
  if (detail.clarifications.length) {
    gap(8);
    write("Clarifications", 12, { bold: true });
    for (const c of detail.clarifications) {
      write(`Q${c.number} · ${CLARIFICATION_LABEL[c.status] ?? c.status}${c.deadline ? ` · ask by ${exportTime(c.deadline)}` : ""}`, 9, { color: grey, bold: true });
      write(c.question, 10);
      if (c.answer) write(`Answer: ${c.answer}`, 10);
      gap(3);
    }
  }
  footer(`Orion Projects · ${tenderRef(t.number)} · exported ${exportTime(new Date().toISOString())} by ${exportedBy}${withPricing ? " · includes pricing — confidential" : ""}`);
  return doc.output("arraybuffer");
}

/** The list on landscape A4: the same columns as the CSV, fewer of them so they fit. */
export async function tendersListPdf(list: ExportTender[], withPricing: boolean, exportedBy: string): Promise<ArrayBuffer> {
  const { doc, W, M, state, write, gap, footer } = await newDoc(true);
  write(`Tenders · ${list.length}`, 14, { bold: true });
  gap(6);
  // Ref, Reference, Title, Authority, Category, Status, Estimate, Submission deadline, Owner (+ Our bid, Margin)
  const pick = [0, 1, 3, 4, 5, 6, 7, 10, 11];
  const head = pick.map((i) => EXPORT_HEAD[i]).concat(withPricing ? [EXPORT_PRICING_HEAD[0], EXPORT_PRICING_HEAD[2]] : []);
  const widths = [44, 70, 160, 100, 64, 56, 60, 72, 66].concat(withPricing ? [56, 52] : []);
  const scale = (W - M * 2) / widths.reduce((a, b) => a + b, 0);
  const cols = widths.map((w) => w * scale);
  const row = (cells: string[], bold: boolean) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...(bold ? grey : ink));
    const wrapped = cells.map((c, i) => (doc.splitTextToSize(c || "", cols[i] - 4) as string[]).slice(0, 3));
    const h = Math.max(...wrapped.map((w) => w.length)) * 9.5 + 4;
    if (state.y + h > doc.internal.pageSize.getHeight() - M) {
      doc.addPage();
      state.y = M;
    }
    let x = M;
    wrapped.forEach((lines, i) => {
      lines.forEach((l, j) => doc.text(l, x, state.y + 8 + j * 9.5));
      x += cols[i];
    });
    state.y += h;
    doc.setDrawColor(226, 232, 240);
    doc.line(M, state.y - 1, W - M, state.y - 1);
  };
  row(head, true);
  for (const t of list) {
    const all = exportCells(t, withPricing);
    const cells = pick.map((i) => String(all[i] ?? ""));
    if (withPricing) cells.push(String(all[EXPORT_HEAD.length] ?? ""), String(all[EXPORT_HEAD.length + 2] ?? ""));
    row(cells, false);
  }
  footer(`Orion Projects · tenders · exported ${exportTime(new Date().toISOString())} by ${exportedBy}${withPricing ? " · includes pricing — confidential" : ""}`);
  return doc.output("arraybuffer");
}
