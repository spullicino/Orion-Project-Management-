import { describe, expect, it } from "vitest";
import { canNudgeAgain, groupReactions, isAnswered, nudgeableComment, waitedFor } from "@/lib/nudges";

const at = (h: number) => new Date(Date.UTC(2027, 0, 10, h)).toISOString();
const c = (id: string, author: string | null, h: number) => ({ id, author_id: author, created_at: at(h) });

describe("comment nudges", () => {
  it("a comment is answered when someone else writes after it", () => {
    const list = [c("1", "me", 8), c("2", "me", 9), c("3", "joe", 10)];
    expect(isAnswered(list, list[0])).toBe(true);
    expect(isAnswered(list, list[2])).toBe(false);
    expect(isAnswered([c("1", "me", 8), c("2", "me", 9)], c("1", "me", 8))).toBe(false);
  });

  it("the Nudge button goes on my latest comment, only while unanswered", () => {
    expect(nudgeableComment([c("1", "me", 8), c("2", "me", 9)], "me")?.id).toBe("2");
    expect(nudgeableComment([c("1", "me", 8), c("2", "joe", 9)], "me")).toBeNull();
    expect(nudgeableComment([c("1", "joe", 8), c("2", "me", 9)], "me")?.id).toBe("2");
    expect(nudgeableComment([c("1", "joe", 8)], "me")).toBeNull();
  });

  it("nudge again only after a day (20 hours), counting automatic reminders", () => {
    const now = Date.parse(at(23));
    expect(canNudgeAgain(undefined, now)).toBe(true);
    expect(canNudgeAgain({ nudged_at: at(8), auto_sent_at: null }, now)).toBe(false);
    expect(canNudgeAgain({ nudged_at: at(2), auto_sent_at: null }, now)).toBe(true);
    expect(canNudgeAgain({ nudged_at: at(2), auto_sent_at: at(12) }, now)).toBe(false);
  });

  it("says how long it's been", () => {
    const now = Date.parse(at(20));
    expect(waitedFor(at(20), now)).toBe("a few minutes");
    expect(waitedFor(at(19), now)).toBe("1 hour");
    expect(waitedFor(at(15), now)).toBe("5 hours");
    expect(waitedFor(new Date(now - 3 * 86_400_000).toISOString(), now)).toBe("3 days");
  });

  it("someone else's reaction counts as the reply; my own doesn't", () => {
    const list = [c("1", "joe", 8), c("2", "me", 9)];
    expect(nudgeableComment(list, "me", { "2": [{ user_id: "me" }] })?.id).toBe("2");
    expect(nudgeableComment(list, "me", { "2": [{ user_id: "joe" }] })).toBeNull();
    expect(nudgeableComment(list, "me", { "1": [{ user_id: "ann" }] })?.id).toBe("2");
  });

  it("groups reactions into chips", () => {
    const g = groupReactions(
      [
        { emoji: "👍", user_id: "joe", name: "Joe Borg" },
        { emoji: "❤️", user_id: "ann", name: "Ann Vella" },
        { emoji: "👍", user_id: "me", name: "Me" },
      ],
      "me",
    );
    expect(g).toEqual([
      { emoji: "👍", count: 2, names: ["Joe Borg", "You"], mine: true },
      { emoji: "❤️", count: 1, names: ["Ann Vella"], mine: false },
    ]);
    expect(groupReactions(undefined, "me")).toEqual([]);
  });
});
