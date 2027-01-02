import { LINE_KIND_LABEL, MILESTONE_TRIGGER_LABEL, money, OPTION_KIND_LABEL, type LineKind, type MilestoneTrigger, type OptionKind } from "@/lib/quotes";
import { ATTACHMENT_KIND_LABEL, companyLine, missingCompanyDetails, type CustomerDoc, type CustomerSection } from "@/lib/quote-send";

/**
 * The customer's PDF of a quote (Prompt 25B): made only from the customer version (app.quote_customer_doc),
 * so a cost, margin or supplier can't get into it. Company details Shawn hasn't supplied print as clearly
 * marked placeholders. A draft preview says DRAFT on every page.
 */
export type PdfLogo = { data: Uint8Array; format: "PNG" | "JPEG"; width: number; height: number };
export type QuotePdfOptions = { draft: boolean; issued: string; logo?: PdfLogo | null };

const ink: [number, number, number] = [15, 23, 42];
const grey: [number, number, number] = [100, 116, 139];
const blue: [number, number, number] = [45, 87, 163];
const warn: [number, number, number] = [185, 28, 28];

const dmy = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const qty = (n: number | undefined) => (n === undefined || n === null ? "" : new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 }).format(n));

/** Width and height of a PNG or JPEG (to keep the logo's shape). null: not one of those. */
export function imageSize(bytes: Uint8Array): { format: "PNG" | "JPEG"; width: number; height: number } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { format: "PNG", width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { format: "JPEG", height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}

export async function quotePdf(d: CustomerDoc, o: QuotePdfOptions): Promise<ArrayBuffer> {
  const { jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 42;
  let y = M;
  const c = d.company;
  const ref = `${d.quote.ref} rev ${d.revision.rev}`;
  doc.setProperties({ title: `${ref} — ${d.quote.title}`, subject: "Quotation", creator: "Orion Projects" });

  const font = (size: number, bold = false, color: [number, number, number] = ink, italic = false) => {
    doc.setFont("helvetica", bold ? (italic ? "bolditalic" : "bold") : italic ? "italic" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const room = (h: number) => {
    if (y + h > H - 60) {
      doc.addPage();
      y = M;
    }
  };
  const para = (text: string, size = 10, opts: { bold?: boolean; color?: [number, number, number]; gapAfter?: number; maxW?: number; x?: number } = {}) => {
    font(size, opts.bold, opts.color);
    const lines = doc.splitTextToSize(text, opts.maxW ?? W - M * 2) as string[];
    for (const line of lines) {
      room(size * 1.35);
      doc.text(line, opts.x ?? M, y + size);
      y += size * 1.35;
    }
    y += opts.gapAfter ?? 6;
  };
  const heading = (text: string) => {
    room(34);
    y += 8;
    font(12, true, blue);
    doc.text(text, M, y + 12);
    y += 20;
  };
  const afterTable = () => {
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 10;
  };
  // A company detail: the real value, or a red "[… — to be supplied]".
  const detail = (v: string | null | undefined, what: string) => ({ text: companyLine(v, what), missing: !(v && v.trim()) });

  // ---- Header: logo (or the name) on the left, the company on the right.
  let logoH = 0;
  if (o.logo) {
    try {
      const ratio = o.logo.width / o.logo.height;
      const w = Math.min(170, ratio * 46);
      const h = w / ratio;
      doc.addImage(o.logo.data, o.logo.format, M, y, w, h);
      logoH = h;
    } catch {
      logoH = 0;
    }
  }
  const right = W - M;
  const company = [
    detail(c.registered_name, "Registered company name"),
    ...(c.trading_name?.trim() ? [{ text: `Trading as ${c.trading_name.trim()}`, missing: false }] : []),
    ...companyLine(c.address, "Registered address").split(/\n/).map((t) => ({ text: t, missing: !c.address?.trim() })),
    { text: `VAT no. ${companyLine(c.vat_number, "VAT number")}`, missing: !c.vat_number?.trim() },
    { text: `Company reg. ${companyLine(c.company_number, "Company registration number")}`, missing: !c.company_number?.trim() },
    ...[c.phone, c.email, c.website].filter((x): x is string => !!x?.trim()).map((t) => ({ text: t.trim(), missing: false })),
  ];
  let cy = y;
  company.forEach((line, i) => {
    font(i === 0 ? 11 : 8.5, i === 0, line.missing ? warn : i === 0 ? ink : grey);
    doc.text(line.text, right, cy + (i === 0 ? 11 : 9), { align: "right", maxWidth: 260 });
    cy += i === 0 ? 14 : 11;
  });
  if (!logoH) {
    font(16, true, blue);
    doc.text(c.trading_name?.trim() || c.registered_name?.trim() || "Orion Group", M, y + 16);
    logoH = 24;
  }
  y = Math.max(y + logoH, cy) + 14;
  doc.setDrawColor(2, 181, 239);
  doc.setLineWidth(2);
  doc.line(M, y, right, y);
  y += 18;

  // ---- Title and the quote's details.
  font(20, true);
  doc.text("Quotation", M, y + 18);
  font(11, true, blue);
  doc.text(ref, right, y + 16, { align: "right" });
  y += 32;
  para(d.quote.title, 12, { bold: true, gapAfter: 8 });
  const cl = d.client;
  const meta: [string, string][] = [
    ["Quotation", ref],
    ["Date", dmy(o.issued)],
    ["Valid until", dmy(d.revision.valid_until)],
    ["Client", cl?.name ?? "—"],
    ...(cl?.address ? ([["Address", cl.address]] as [string, string][]) : []),
    ...(cl?.vat_no ? ([["Client VAT no.", cl.vat_no]] as [string, string][]) : []),
    ...(cl?.site ? ([["Site", [cl.site.name, cl.site.address].filter(Boolean).join(", ")]] as [string, string][]) : []),
    ...(cl?.contact?.name || cl?.contact?.email ? ([["Attention", [cl.contact?.name, cl.contact?.email].filter(Boolean).join(" · ")]] as [string, string][]) : []),
  ];
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    body: meta,
    theme: "plain",
    styles: { fontSize: 9, cellPadding: { top: 2, bottom: 2, left: 0, right: 6 }, textColor: ink },
    columnStyles: { 0: { cellWidth: 90, textColor: grey } },
  });
  afterTable();

  if (d.revision.intro) para(d.revision.intro, 10, { gapAfter: 8 });
  if (d.revision.scope) {
    heading("Scope of works");
    para(d.revision.scope, 10);
  }

  // ---- Prices: each option, its sections, then its totals.
  const display = d.revision.price_display;
  const sectionTable = (s: CustomerSection) => {
    const itemised = display === "itemised";
    const head = itemised ? [["Description", "Qty", "Unit", "Unit price", "Disc.", "VAT", "Total"]] : [["Description", "Qty", "Unit"]];
    const body = s.lines.map((l) => {
      if (l.kind === "note") return [{ content: l.description, colSpan: head[0].length, styles: { fontStyle: "italic" as const, textColor: grey } }];
      const desc = l.kind === "provisional_sum" ? `${l.description} (${LINE_KIND_LABEL[l.kind as LineKind] ?? "Provisional sum"})` : l.description;
      return itemised
        ? [desc, qty(l.qty), l.unit ?? "", l.unit_price === undefined ? "" : money(l.unit_price), l.discount_pct ? `${l.discount_pct}%` : "", l.vat ?? "", l.total === undefined ? "" : money(l.total)]
        : [desc, qty(l.qty), l.unit ?? ""];
    });
    const foot =
      display !== "lump_sum" && s.subtotal !== null
        ? [[{ content: `${s.title} — subtotal excl. VAT:   ${money(s.subtotal)}`, colSpan: head[0].length, styles: { halign: "right" as const } }]]
        : undefined;
    room(60);
    font(10.5, true);
    doc.text(s.title, M, y + 11);
    y += 16;
    if (s.description) para(s.description, 9, { color: grey, gapAfter: 2 });
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head,
      body: body.length ? body : [[{ content: "—", colSpan: head[0].length }]],
      foot,
      theme: "striped",
      headStyles: { fillColor: [241, 245, 249], textColor: ink, fontStyle: "bold", fontSize: 8.5 },
      footStyles: { fillColor: [255, 255, 255], textColor: ink, fontStyle: "bold", fontSize: 9 },
      styles: { fontSize: 9, cellPadding: 4, textColor: ink, overflow: "linebreak" },
      columnStyles: itemised
        ? { 1: { halign: "right", cellWidth: 38 }, 2: { cellWidth: 38 }, 3: { halign: "right", cellWidth: 70 }, 4: { halign: "right", cellWidth: 36 }, 5: { cellWidth: 52 }, 6: { halign: "right", cellWidth: 72 } }
        : { 1: { halign: "right", cellWidth: 50 }, 2: { cellWidth: 50 } },
    });
    afterTable();
  };
  for (const opt of d.options) {
    heading(opt.kind === "base" ? (d.options.length > 1 ? (/^base$/i.test(opt.label.trim()) ? "Base price" : `${opt.label} (base price)`) : "Price") : `${OPTION_KIND_LABEL[opt.kind as OptionKind]}: ${opt.label}`);
    if (opt.kind === "optional") para("Priced on top of the base, if you choose it.", 9, { color: grey, gapAfter: 4 });
    if (opt.kind === "alternative") para("Instead of the base, if you choose it.", 9, { color: grey, gapAfter: 4 });
    for (const s of opt.sections) sectionTable(s);
    const totals: [string, string][] = [
      ["Total excl. VAT", money(opt.sell_excl)],
      ...opt.vat.map((v) => [v.kind === "standard" || v.kind === "reduced" ? `VAT ${v.rate}% on ${money(v.base)}` : `${v.kind === "reverse_charge" ? "Reverse charge" : v.kind === "exempt" ? "Exempt" : "Zero-rated"} on ${money(v.base)}`, money(v.vat)] as [string, string]),
      ["Total incl. VAT", money(opt.sell_incl)],
    ];
    room(18 * totals.length + 10);
    autoTable(doc, {
      startY: y,
      margin: { left: W - M - 260, right: M },
      body: totals,
      theme: "plain",
      styles: { fontSize: 9.5, cellPadding: 3, textColor: ink },
      columnStyles: { 0: { halign: "right" }, 1: { halign: "right", cellWidth: 90 } },
      didParseCell: (h) => {
        if (h.row.index === totals.length - 1 || h.row.index === 0) h.cell.styles.fontStyle = "bold";
      },
    });
    afterTable();
  }

  // ---- Payment milestones, terms, attachments, bank details.
  if (d.milestones.length) {
    heading("Payment");
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [["Milestone", "Share", "When"]],
      body: d.milestones.map((m) => [m.label, `${m.pct}%`, m.trigger === "on_date" ? dmy(m.due_date) : (MILESTONE_TRIGGER_LABEL[m.trigger as MilestoneTrigger] ?? m.trigger)]),
      theme: "striped",
      headStyles: { fillColor: [241, 245, 249], textColor: ink, fontStyle: "bold", fontSize: 8.5 },
      styles: { fontSize: 9, cellPadding: 4, textColor: ink },
      columnStyles: { 1: { halign: "right", cellWidth: 60 }, 2: { cellWidth: 130 } },
    });
    afterTable();
  }
  if (d.revision.deposit_pct || d.revision.payment_terms) {
    if (!d.milestones.length) heading("Payment");
    if (d.revision.deposit_pct) para(`Deposit: ${d.revision.deposit_pct}% on acceptance.`, 10);
    if (d.revision.payment_terms) para(d.revision.payment_terms, 10);
  }
  for (const [title, body] of [
    ["Exclusions", d.revision.exclusions],
    ["Assumptions", d.revision.assumptions],
    ["Terms and conditions", d.revision.terms],
  ] as const) {
    if (!body) continue;
    heading(title);
    para(body, 9.5);
  }
  if (d.attachments.length) {
    heading("Documents with this quotation");
    for (const a of d.attachments) para(`•  ${a.name}  (${ATTACHMENT_KIND_LABEL[a.kind as keyof typeof ATTACHMENT_KIND_LABEL] ?? a.kind})`, 9.5, { gapAfter: 0 });
    y += 6;
  }
  heading("Bank details");
  for (const [label, v, what] of [
    ["Bank", c.bank_name, "Bank name"],
    ["Account name", c.bank_account_name, "Account name"],
    ["IBAN", c.bank_iban, "IBAN"],
    ["BIC / SWIFT", c.bank_bic, "BIC"],
  ] as const) {
    const x = detail(v, what);
    room(14);
    font(9.5, false, grey);
    doc.text(label, M, y + 10);
    font(9.5, false, x.missing ? warn : ink);
    doc.text(x.text, M + 90, y + 10);
    y += 14;
  }

  // ---- Every page: DRAFT mark (previews), the reference and page number, the footer.
  const missing = missingCompanyDetails(c);
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    if (o.draft) {
      // See-through, so nothing under it is hidden.
      const g = doc as unknown as { GState: new (o: { opacity: number }) => unknown; setGState: (g: unknown) => void };
      g.setGState(new g.GState({ opacity: 0.12 }));
      font(58, true, [71, 85, 105]);
      doc.text("DRAFT — NOT SENT", W / 2, H / 2 + 60, { align: "center", angle: 35 });
      g.setGState(new g.GState({ opacity: 1 }));
    }
    font(7.5, false, grey);
    const foot = [c.footer?.trim(), `${ref} · page ${i} of ${pages}`].filter(Boolean).join("   ·   ");
    doc.text(foot, W / 2, H - 24, { align: "center", maxWidth: W - M * 2 });
    if (o.draft && (missing.length || !c.confirmed || !c.vat_signed_off)) {
      font(7.5, true, warn);
      const why = [missing.length ? `to be supplied: ${missing.join(", ")}` : null, !c.confirmed ? "details not confirmed" : null, !c.vat_signed_off ? "VAT rates not signed off by the accountant" : null]
        .filter(Boolean)
        .join(" · ");
      doc.text(`Draft preview — ${why}`, W / 2, H - 36, { align: "center", maxWidth: W - M * 2 });
    }
  }
  return doc.output("arraybuffer");
}
