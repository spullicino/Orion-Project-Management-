import { describe, expect, it } from "vitest";
import { addRecent, fold, groupHits, helpHits, readRecent, type SearchHit } from "@/lib/search";

const hit = (kind: SearchHit["kind"], title: string, score = 0.8): SearchHit => ({ kind, id: title, title, subtitle: null, link: `/x/${encodeURIComponent(title)}`, score });

describe("search everywhere", () => {
  it("ignores capitals and Maltese accents", () => {
    expect(fold("Żammit Ħal Għargħur Ċirkewwa")).toBe("zammit hal gharghur cirkewwa");
  });
  it("tickets and customers first; an exact number jumps to the top", () => {
    const groups = groupHits([hit("task", "Fix intercom"), hit("site", "Flat 5"), hit("ticket", "OGT-1 · Intercom", 0.7), hit("customer", "Solair", 0.9)]);
    expect(groups.map((g) => g.key)).toEqual(["tickets", "customers", "tasks"]);
    expect(groups[1].hits.map((h) => h.title)).toEqual(["Solair", "Flat 5"]);
    expect(groupHits([hit("ticket", "a"), hit("material", "Material request #12", 2)])[0].key).toBe("materials");
  });
  it("finds Help guides you're allowed to see", () => {
    const topics = [
      { id: "leave", title: "Leave", summary: "", guides: [{ title: "Ask for leave" }, { title: "Approve leave", minRole: "manager" as const }] },
    ];
    const tech = (min?: string) => !min || min === "technician";
    expect(helpHits(topics, "leave", tech).map((h) => h.title)).toEqual(["Ask for leave"]);
    expect(helpHits(topics, "approve leave", () => true)[0]).toMatchObject({ link: "/help#leave", score: 0.9 });
    expect(helpHits(topics, "x", () => true)).toEqual([]);
  });
  it("keeps the last 6 opened, newest first, and ignores junk", () => {
    let list: SearchHit[] = [];
    for (const t of ["a", "b", "c", "d", "e", "f", "g", "b"]) list = addRecent(list, hit("task", t));
    expect(list.map((h) => h.title)).toEqual(["b", "g", "f", "e", "d", "c"]);
    expect(readRecent("not json")).toEqual([]);
    expect(readRecent(JSON.stringify([{ title: "x", link: "https://evil.example" }]))).toEqual([]);
  });
});
