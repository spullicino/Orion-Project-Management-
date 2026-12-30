import { describe, expect, it } from "vitest";
import * as aftersales from "@/lib/aftersales";
import * as health from "@/lib/health";
import * as leave from "@/lib/leave";
import * as maintenance from "@/lib/maintenance";
import * as status from "@/lib/status";
import * as general from "@/types/general-tasks";
import * as materials from "@/types/materials";

describe("one status vocabulary (lib/status.ts)", () => {
  it("the old names are the same objects as lib/status", () => {
    expect(aftersales.TICKET_STATUS).toBe(status.TICKET_STATUS);
    expect(aftersales.TICKET_PRIORITY).toBe(status.TICKET_PRIORITY);
    expect(aftersales.OPEN_STATUSES).toBe(status.OPEN_TICKET_STATUSES);
    expect(materials.MATERIAL_STATUS).toBe(status.MATERIAL_STATUS);
    expect(materials.OPEN_STATUSES).toBe(status.OPEN_MATERIAL_STATUSES);
    expect(leave.STATUS_LABEL).toBe(status.LEAVE_STATUS_LABEL);
    expect(general.GENERAL_STATUSES).toBe(status.GENERAL_STATUSES);
    expect(health.HEALTH_LABEL).toBe(status.HEALTH_LABEL);
    expect(maintenance.MAINT_KIND).toBe(status.MAINT_KIND);
  });
  it("keeps today's wording", () => {
    expect(status.TICKET_STATUSES.map((s) => status.TICKET_STATUS[s].label)).toEqual(["New", "Assigned", "In progress", "Waiting for customer", "Resolved", "Closed"]);
    expect(status.PROJECT_STATUSES.map((s) => status.PROJECT_STATUS[s].label)).toEqual(["Active", "On hold", "Completed", "Archived"]);
    expect(status.GENERAL_STATUSES.map((s) => s.label)).toEqual(["Not started", "Working on it", "Waiting", "Done"]);
    expect(status.LEAVE_STATUS_LABEL.rejected).toBe("Not approved");
    expect(status.HEALTH_LABEL).toEqual({ red: "At risk", amber: "Needs attention", green: "On track" });
  });
  it("every status has a label and colour", () => {
    for (const map of [status.TICKET_STATUS, status.TICKET_PRIORITY, status.MATERIAL_STATUS, status.PROJECT_STATUS, status.MAINT_KIND])
      for (const v of Object.values(map)) expect(v.label && v.tone).toBeTruthy();
    for (const g of status.GENERAL_STATUSES) expect(g.color).toMatch(/^#[0-9a-f]{6}$/);
  });
});
