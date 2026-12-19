import { describe, expect, it } from "vitest";
import { wholeMessageShown } from "@/lib/notification-read";

describe("✓ mark as read without opening", () => {
  it("only when the whole message is on screen", () => {
    expect(wholeMessageShown({ body: "Data cabling" }, false)).toBe(true);
    expect(wholeMessageShown({ body: null }, false)).toBe(true); // title only
    expect(wholeMessageShown({ body: "Long text…" }, true)).toBe(false); // cut by the 2 lines
    expect(wholeMessageShown({ body: "x".repeat(200) }, false)).toBe(false); // saved cut short
    expect(wholeMessageShown({ body: "See photos", files: 2 }, false)).toBe(false); // 📎
  });
});

describe("which project a notification is about", () => {
  it("names the project unless the title already does", async () => {
    const { projectLabel, pushBody } = await import("@/lib/notification-read");
    expect(projectLabel("Mark Borg assigned you a task", "OG5376 - Solair")).toBe("OG5376 - Solair");
    expect(projectLabel("Tom posted a daily update · Mosta Solar", "Mosta Solar")).toBeNull();
    expect(projectLabel("Your leave was approved", null)).toBeNull();
    expect(pushBody("Mark Borg assigned you a task", "Data cabling", "OG5376 - Solair")).toBe("OG5376 - Solair · Data cabling");
    expect(pushBody("Overdue: Electrical first fix", null, "Solair")).toBe("Solair");
    expect(pushBody("Leave approved", "Mon 22 Dec", null)).toBe("Mon 22 Dec");
  });
});
