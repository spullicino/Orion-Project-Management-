"use client";

import type { SheetData } from "write-excel-file/browser";
import { decimalHours, maltaDate, maltaTime, mapLink, placeLabel, type DayRow } from "@/lib/attendance";

/** Timesheet workbook: totals per person, one row per person per day, and every punch. */
export async function downloadTimesheet(rows: DayRow[], names: Record<string, string>, fileName: string, projectNames: Record<string, string> = {}) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const bold = (value: string) => ({ value, fontWeight: "bold" as const });
  const date = (d: string) => ({ value: new Date(`${d}T12:00:00Z`), format: "dd/mm/yyyy" });
  const name = (id: string) => names[id] ?? "Unknown";
  const asc = [...rows].sort((a, b) => a.date.localeCompare(b.date) || name(a.userId).localeCompare(name(b.userId)));

  const flags = (r: DayRow) =>
    [
      r.ongoing && "still in",
      r.flags.missingOut && "no punch-out",
      r.flags.missingIn && "no punch-in",
      r.flags.away && `away from site ×${r.flags.away}`,
      r.flags.offProject && `not at the project site ×${r.flags.offProject}`,
      r.flags.noLocation && `no location ×${r.flags.noLocation}`,
      r.flags.edited && "corrected by a manager",
      r.flags.offline && "sent later (no signal)",
    ]
      .filter(Boolean)
      .join(", ");

  const totals = new Map<string, { days: Set<string>; min: number }>();
  for (const r of asc) {
    const t = totals.get(r.userId) ?? { days: new Set<string>(), min: 0 };
    t.days.add(r.date);
    t.min += r.workedMin;
    totals.set(r.userId, t);
  }
  const totalsSheet: SheetData = [
    ["Person", "Days worked", "Hours"].map(bold),
    ...[...totals.entries()]
      .sort((a, b) => name(a[0]).localeCompare(name(b[0])))
      .map(([id, t]) => [{ value: name(id) }, { value: t.days.size }, { value: decimalHours(t.min) }]),
  ];
  const daysSheet: SheetData = [
    ["Date", "Person", "First in", "Last out", "Hours worked", "Breaks (hours)", "Punches", "Check"].map(bold),
    ...asc.map((r) => [
      date(r.date),
      { value: name(r.userId) },
      r.firstIn ? { value: maltaTime(r.firstIn) } : null,
      r.lastOut ? { value: maltaTime(r.lastOut) } : null,
      { value: decimalHours(r.workedMin) },
      { value: decimalHours(r.breakMin) },
      { value: r.punches.length },
      { value: flags(r), wrap: true },
    ]),
  ];
  const punchesSheet: SheetData = [
    ["Date", "Time", "Person", "In / out", "Where", "Accuracy (m)", "Project", "At the project site", "Distance from project site (m)", "Map", "How", "Manager's note"].map(bold),
    ...asc.flatMap((r) =>
      r.punches.map((p) => [
        date(maltaDate(p.at)),
        { value: maltaTime(p.at) },
        { value: name(p.user_id) },
        { value: p.kind === "in" ? "In" : "Out" },
        { value: placeLabel(p) },
        p.accuracy_m != null ? { value: Math.round(p.accuracy_m) } : null,
        p.project_id ? { value: projectNames[p.project_id] ?? "Project" } : null,
        p.project_place === "at_project"
          ? { value: "Yes" }
          : p.project_place === "away_from_project"
            ? { value: "No" }
            : p.project_place === "no_project_location"
              ? { value: "Project has no site set" }
              : null,
        p.project_distance_m != null ? { value: p.project_distance_m } : null,
        p.lat != null && p.lng != null ? { value: mapLink(p.lat, p.lng) } : null,
        { value: p.source === "manager" ? "Added by a manager" : p.source === "offline" ? "Phone (sent later)" : "Phone" },
        p.edit_reason ? { value: p.edit_reason, wrap: true } : null,
      ]),
    ),
  ];
  await writeXlsxFile([
    { data: totalsSheet, sheet: "Totals", stickyRowsCount: 1, columns: [{ width: 26 }, { width: 12 }, { width: 10 }] },
    { data: daysSheet, sheet: "Days", stickyRowsCount: 1, columns: [{ width: 12 }, { width: 24 }, { width: 9 }, { width: 9 }, { width: 13 }, { width: 14 }, { width: 9 }, { width: 50 }] },
    { data: punchesSheet, sheet: "Punches", stickyRowsCount: 1, columns: [{ width: 12 }, { width: 8 }, { width: 24 }, { width: 8 }, { width: 40 }, { width: 12 }, { width: 28 }, { width: 18 }, { width: 16 }, { width: 44 }, { width: 20 }, { width: 40 }] },
  ]).toFile(fileName);
}
