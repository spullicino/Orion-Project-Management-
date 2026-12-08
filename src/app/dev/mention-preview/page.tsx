"use client";

import { notFound } from "next/navigation";
import { useState } from "react";
import { MentionBox, MentionText, type MentionPerson } from "@/components/ui/mention-box";

const PEOPLE: MentionPerson[] = [
  { id: "1", name: "Maria Borg" },
  { id: "2", name: "Mark Camilleri" },
  { id: "3", name: "Tina Vella" },
  { id: "4", name: "John Zammit" },
];

/** Development-only preview of tagging people in a task comment (no database). */
export default function MentionPreview() {
  const [value, setValue] = useState("");
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <main className="mx-auto grid max-w-md gap-4 px-4 py-6">
      <h1 className="text-xl font-bold">Comments</h1>
      <div className="flex gap-3 rounded-xl bg-muted/60 px-3 py-2">
        <div>
          <p className="text-sm font-semibold">Tina Vella</p>
          <MentionText text="@Maria Borg the partitions on level 2 are done — can you check before plastering?" people={PEOPLE} />
        </div>
      </div>
      <div className="h-56" />
      <MentionBox value={value} onValueChange={setValue} people={PEOPLE} onPick={() => {}} placement="above" placeholder="Write a comment… type @ to tag someone" aria-label="Write a comment" rows={2} />
    </main>
  );
}
