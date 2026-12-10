import { describe, expect, it } from "vitest";
import { autoGroupFor, groupKey, statusStage } from "@/lib/board";

const groups = [
  { id: "plan", name: "Planning", position: 1 },
  { id: "prog", name: "🚧 In-Progress", position: 2 },
  { id: "done", name: "✅ Completed", position: 3 },
];

describe("moving a task to the group that matches its status", () => {
  it("matches group names ignoring capitals, emoji and punctuation", () => {
    expect(groupKey("✅ In-Progress ")).toBe("in progress");
  });
  it("Working on it → In progress, Done → Done, Stuck stays", () => {
    expect(autoGroupFor({ name: "Working on it", is_done: false }, groups)?.id).toBe("prog");
    expect(autoGroupFor({ name: "Done", is_done: true }, groups)?.id).toBe("done");
    expect(autoGroupFor({ name: "Stuck", is_done: false }, groups)).toBeNull();
    expect(statusStage({ name: "Stuck", is_done: false })).toBeNull();
  });
  it("Not started stays put when there's no To do group; projects split by phase don't move", () => {
    expect(autoGroupFor({ name: "Not started", is_done: false }, groups)).toBeNull();
    expect(autoGroupFor({ name: "Done", is_done: true }, [{ id: "a", name: "Installation", position: 1 }])).toBeNull();
    expect(autoGroupFor({ name: "Not started", is_done: false }, [...groups, { id: "todo", name: "To do", position: 0 }])?.id).toBe("todo");
  });
});
