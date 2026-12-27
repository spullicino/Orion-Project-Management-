import { describe, expect, it } from "vitest";
import { nameScore, nameWords, suggestCustomers } from "@/lib/customer-match";

describe("matching Clients with Aftersales customers", () => {
  it("ignores Ltd, capitals, punctuation and accents", () => {
    expect(nameWords("The Solair Developments Ltd.")).toEqual(["solair", "developments"]);
    expect(nameScore("Solair Developments Ltd", "solair developments")).toBe(1);
    expect(nameScore("Café Cordina & Co", "CAFE CORDINA")).toBe(1);
  });
  it("scores partial and unrelated names", () => {
    expect(nameScore("Solair", "Solair Owners Association")).toBe(0.8);
    expect(nameScore("Mark Borg", "Mark Vella")).toBeCloseTo(1 / 3);
    expect(nameScore("Mark Borg", "Joe Vella")).toBe(0);
  });
  it("suggests the best few, best first", () => {
    const list = [
      { id: "1", name: "Solair Owners Association", client_id: null },
      { id: "2", name: "Solair Developments", client_id: null },
      { id: "3", name: "Mater Dei Hospital", client_id: null },
    ];
    expect(suggestCustomers("Solair Developments Ltd", list).map((c) => c.id)).toEqual(["2"]);
    expect(suggestCustomers("Solair", list).map((c) => c.id)).toEqual(["2", "1"]);
  });
});
