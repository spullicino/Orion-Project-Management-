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
