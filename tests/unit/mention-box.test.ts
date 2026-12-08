import { describe, expect, it } from "vitest";
import { keptMentions } from "@/components/ui/mention-box";

describe("tagging people in comments", () => {
  const maria = { id: "a", name: "Maria Borg" };
  const john = { id: "b", name: "John Vella" };
  it("keeps only people still named in the text, once each", () => {
    expect(keptMentions("@Maria Borg please check, thanks @Maria Borg", [maria, john])).toEqual(["a"]);
    expect(keptMentions("no one tagged", [maria])).toEqual([]);
  });
});
