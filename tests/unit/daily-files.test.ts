import { describe, expect, it } from "vitest";
import { updateRows } from "@/lib/diary/export-rows";
import { fileSize } from "@/lib/files";
import { fileLabel, wholeMessageShown } from "@/lib/notification-read";
import { dailyFilesSchema, DAILY_FILE_MAX_BYTES } from "@/lib/validation/diary";
import type { DailyUpdate } from "@/types/diary";

const ID = "11111111-1111-4111-8111-111111111111";

describe("files on daily updates", () => {
  it("shows sizes the way people say them", () => {
    expect(fileSize(300)).toBe("1 KB");
    expect(fileSize(850 * 1024)).toBe("850 KB");
    expect(fileSize(3.4 * 1024 * 1024)).toBe("3.4 MB");
    expect(fileSize(42 * 1024 * 1024)).toBe("42 MB");
    expect(fileSize(null)).toBe("");
  });

  it("accepts up to 50 MB per file and 10 files at a time", () => {
    const f = (size: number) => ({ id: ID, name: "Drawing A-102.pdf", type: "application/pdf", size });
    expect(dailyFilesSchema.safeParse({ update_id: ID, files: [f(DAILY_FILE_MAX_BYTES)] }).success).toBe(true);
    expect(dailyFilesSchema.safeParse({ update_id: ID, files: [f(DAILY_FILE_MAX_BYTES + 1)] }).success).toBe(false);
    expect(dailyFilesSchema.safeParse({ update_id: ID, files: Array.from({ length: 11 }, () => f(10)) }).success).toBe(false);
    expect(dailyFilesSchema.safeParse({ update_id: ID, files: [] }).success).toBe(false);
  });

  it("the 🔔 counts photos and files apart on daily updates", () => {
    expect(fileLabel({ type: "daily.new", files: 3, docs: 1 })).toBe("3 photos · 1 file");
    expect(fileLabel({ type: "daily.new", files: 0, docs: 2 })).toBe("2 files");
    expect(fileLabel({ type: "daily.new", files: 1 })).toBe("1 photo");
    expect(fileLabel({ type: "task.comment", files: 2 })).toBe("2 attachments");
    // A file means there's more to see: no ✓ to mark it read without opening.
    expect(wholeMessageShown({ body: "Plans", docs: 1 }, false)).toBe(false);
  });

  it("the spreadsheet export lists the file names", () => {
    const u = {
      id: "u", project_id: "p", author_id: "a", work_date: "2026-12-19", work_done: "x", hours: null, issues: null,
      created_at: "2026-12-19T10:00:00Z", updated_at: "2026-12-19T10:00:00Z", project: { id: "p", name: "Solair", color: "#000" },
      author: { first_name: "Joe", last_name: "", email: null }, photos: [],
      files: [
        { id: "1", daily_update_id: "u", file_name: "A-102.pdf", mime_type: null, size_bytes: 1, uploaded_by: null, created_at: "" },
        { id: "2", daily_update_id: "u", file_name: "Section.dwg", mime_type: null, size_bytes: 1, uploaded_by: null, created_at: "" },
      ],
    } satisfies DailyUpdate;
    expect(updateRows([u])[0].files).toBe("A-102.pdf, Section.dwg");
  });
});
