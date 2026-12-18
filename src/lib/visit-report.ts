import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { LOG_KIND, REMOTE_METHOD } from "@/lib/visits";
import type { RemoteMethod, VisitLogKind } from "@/types/database";

/** Everything printed on a job visit's service report. */
export type VisitReportData = {
  ref: string; // OGT-1042
  visitNumber: number;
  version: number;
  subject: string;
  customer: string | null;
  contact: string | null;
  site: string | null;
  address: string | null;
  technicians: string[];
  logs: { who: string; kind: VisitLogKind; start: string; end: string | null; manual?: boolean }[];
  /** Remote support: how it was given (no site visit, no signatures). */
  remote?: { method: RemoteMethod | null; ref: string | null } | null;
  workDone: string;
  materials: { description: string; quantity: number; unit: string | null }[];
  photos: { label: string; data: Uint8Array; type: "JPEG" | "PNG" }[];
  customerName: string | null;
  customerSignature: Uint8Array | null;
  absentReason: string | null;
  technicianName: string;
  technicianSignature: Uint8Array | null;
  signedAt: string;
  location: { lat: number; lng: number } | null;
  /** The Orion logo (PNG); read from public/ when not given. */
  logo?: Uint8Array | null;
};

const TZ = "Europe/Malta";
const dt = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
const tm = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
const hm = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;
const mins = (a: string, b: string | null) => (b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 60000) : 0);
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

/** Builds the A4 service report PDF (Orion header, times, work done, materials, photos, signatures). */
export async function buildVisitReport(d: VisitReportData): Promise<Buffer> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const CW = W - M * 2;
  let y = M;
  const ensure = (h: number) => {
    if (y + h > H - M - 24) {
      doc.addPage();
      y = M;
    }
  };
  const text = (s: string, size = 10, o: { bold?: boolean; color?: [number, number, number]; x?: number; w?: number; gap?: number } = {}) => {
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...(o.color ?? [15, 23, 42]));
    const lines = doc.splitTextToSize(s, o.w ?? CW) as string[];
    const lh = size * 1.35;
    for (const line of lines) {
      ensure(lh);
      doc.text(line, o.x ?? M, y + size);
      y += lh;
    }
    y += o.gap ?? 0;
  };
  const heading = (s: string) => {
    ensure(40);
    y += 8;
    text(s.toUpperCase(), 9, { bold: true, color: [45, 87, 163], gap: 2 });
    doc.setDrawColor(226, 232, 240);
    doc.line(M, y, W - M, y);
    y += 8;
  };

  // ---- Header
  try {
    const logo = d.logo ?? (await readFile(path.join(process.cwd(), "public/brand/orion-logo.png")));
    const props = doc.getImageProperties(`data:image/png;base64,${b64(logo)}`);
    const lh = 30;
    doc.addImage(`data:image/png;base64,${b64(logo)}`, "PNG", M, y, (props.width / props.height) * lh, lh);
  } catch {
    /* no logo file: carry on */
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(d.remote ? "Remote support report" : "Service report", W - M, y + 14, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`${d.ref} · Visit ${d.visitNumber}${d.version > 1 ? ` (version ${d.version})` : ""}`, W - M, y + 30, { align: "right" });
  y += 48;
  text(d.subject, 13, { bold: true, gap: 4 });

  // ---- Customer and job
  const info: [string, string | null][] = [
    ["Customer", d.customer],
    ["Contact", d.contact],
    ["Site", [d.site, d.address].filter(Boolean).join(" · ") || null],
    ["Support by", d.remote ? [d.remote.method ? REMOTE_METHOD[d.remote.method].label : "Remote", d.remote.ref].filter(Boolean).join(" · ") : null],
    ["Technician(s)", d.technicians.join(", ") || null],
    ["Date", d.logs.length ? dt(d.logs[0].start) : dt(d.signedAt)],
  ];
  for (const [k, v] of info) {
    if (!v) continue;
    const top = y;
    text(k, 9, { color: [100, 116, 139], w: 100 });
    y = top;
    text(v, 10, { x: M + 110, w: CW - 110 });
  }

  // ---- Time
  heading("Time");
  if (d.logs.length) {
    const col = [M, M + 150, M + 230, M + 310, M + 390];
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    ["Who", "What", "From", "To", "Time"].forEach((h, i) => doc.text(h, col[i], y + 9));
    y += 16;
    const totals: Record<VisitLogKind, number> = { travel: 0, onsite: 0, pause: 0, remote: 0 };
    for (const l of d.logs) {
      ensure(16);
      const m = mins(l.start, l.end);
      totals[l.kind] += m;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(l.who, 140)[0] as string, col[0], y + 10);
      doc.text(`${LOG_KIND[l.kind]}${l.manual ? " (added)" : ""}`, col[1], y + 10);
      doc.text(tm(l.start), col[2], y + 10);
      doc.text(l.end ? tm(l.end) : "—", col[3], y + 10);
      doc.text(hm(m), col[4], y + 10);
      y += 16;
    }
    y += 4;
    const sum = d.remote ? `Remote work ${hm(totals.remote)}` : `Travel ${hm(totals.travel)}  ·  On site ${hm(totals.onsite)}`;
    text(`${sum}${totals.pause ? `  ·  Pauses ${hm(totals.pause)}` : ""}`, 10, { bold: true });
  } else {
    text("No times recorded.", 10, { color: [100, 116, 139] });
  }

  // ---- Work done
  heading("Work done");
  text(d.workDone || "—", 10);

  // ---- Materials
  heading("Materials used");
  if (d.materials.length) {
    for (const m of d.materials) {
      const top = y;
      text(`${Number(m.quantity)}${m.unit ? ` ${m.unit}` : ""}`, 10, { bold: true, w: 70 });
      const after = y;
      y = top;
      text(m.description, 10, { x: M + 80, w: CW - 80 });
      y = Math.max(y, after);
    }
  } else {
    text("None.", 10, { color: [100, 116, 139] });
  }

  // ---- Photos (2 per row)
  if (d.photos.length) {
    heading("Photos");
    const gap = 12;
    const pw = (CW - gap) / 2;
    for (let i = 0; i < d.photos.length; i += 2) {
      const row = d.photos.slice(i, i + 2).map((p) => {
        const url = `data:image/${p.type.toLowerCase()};base64,${b64(p.data)}`;
        try {
          const props = doc.getImageProperties(url);
          return { ...p, url, h: Math.min(220, (props.height / props.width) * pw) };
        } catch {
          return null;
        }
      });
      const h = Math.max(...row.map((r) => r?.h ?? 0));
      if (!h) continue;
      ensure(h + 18);
      row.forEach((r, j) => {
        if (!r) return;
        const x = M + j * (pw + gap);
        const props = doc.getImageProperties(r.url);
        const w = Math.min(pw, (props.width / props.height) * r.h);
        doc.addImage(r.url, r.type, x, y, w, r.h);
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(r.label, x, y + r.h + 10);
      });
      y += h + 18;
    }
  }

  // ---- Remote support: confirmation instead of signatures
  if (d.remote) {
    heading("Confirmation");
    text(`Finished by ${d.technicianName} on ${dt(d.signedAt)}.`, 10);
    text(d.customerName ? `Confirmed with ${d.customerName}.` : "Given remotely — no signature needed.", 10, { gap: 4 });
    text("This report was locked when the support was finished.", 8, { color: [100, 116, 139] });
  } else {
    // ---- Signatures
    heading("Sign-off");
    ensure(130);
    const half = (CW - 20) / 2;
    const box = (x: number, title: string, sig: Uint8Array | null, name: string | null, note: string | null) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text(title, x, y + 9);
      doc.setDrawColor(203, 213, 225);
      doc.rect(x, y + 14, half, 70);
      if (sig) {
        try {
          const url = `data:image/png;base64,${b64(sig)}`;
          const props = doc.getImageProperties(url);
          const h = 62;
          const w = Math.min(half - 8, (props.width / props.height) * h);
          doc.addImage(url, "PNG", x + 4, y + 18, w, h);
        } catch {
          /* unreadable signature image */
        }
      } else if (note) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text(doc.splitTextToSize(`Not signed: ${note}`, half - 12) as string[], x + 6, y + 30);
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      if (name) doc.text(name, x, y + 98);
    };
    box(M, "Customer", d.customerSignature, d.customerName, d.absentReason);
    box(M + half + 20, "Technician", d.technicianSignature, d.technicianName, null);
    y += 108;
    text(
      `Signed electronically on ${dt(d.signedAt)}${d.location ? ` near ${d.location.lat.toFixed(5)}, ${d.location.lng.toFixed(5)}` : ""}. This report was locked when signed.`,
      8,
      { color: [100, 116, 139] },
    );
  }

  // ---- Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`Orion Group · ${d.ref} · Visit ${d.visitNumber}`, M, H - 20);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 20, { align: "right" });
  }
  return Buffer.from(doc.output("arraybuffer"));
}
