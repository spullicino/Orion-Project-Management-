import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// 1×1 white PNG
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+hc2rNAAAAABJRU5ErkJggg==", "base64"));

describe("service report PDF", () => {
  it("builds a PDF with times, materials, photos and both signatures", async () => {
    const { buildVisitReport } = await import("@/lib/visit-report");
    const pdf = await buildVisitReport({
      ref: "OGT-1042", visitNumber: 1, version: 1, subject: "Fire panel fault",
      customer: "Solair Owners Assoc.", contact: "Mr Borg", site: "Block A", address: "Triq il-Kbira, Mosta",
      technicians: ["Joseph Borg"],
      logs: [
        { who: "Joseph Borg", kind: "travel", start: "2026-12-03T07:40:00Z", end: "2026-12-03T08:05:00Z" },
        { who: "Joseph Borg", kind: "onsite", start: "2026-12-03T08:05:00Z", end: "2026-12-03T10:20:00Z" },
      ],
      workDone: "Replaced the faulty smoke detector in zone 3 and tested the panel.",
      materials: [{ description: "Optical smoke detector", quantity: 1, unit: "pc" }, { description: "2-core fire cable", quantity: 25, unit: "m" }],
      photos: [{ label: "Before", data: PNG, type: "PNG" }, { label: "After", data: PNG, type: "PNG" }],
      customerName: "Mr Borg", customerSignature: PNG, absentReason: null,
      technicianName: "Joseph Borg", technicianSignature: PNG,
      signedAt: "2026-12-03T10:25:00Z", location: { lat: 35.91, lng: 14.43 },
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
  });
});
