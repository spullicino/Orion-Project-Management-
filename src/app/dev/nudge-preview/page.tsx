"use client";

import { Paperclip, Send } from "lucide-react";
import { notFound } from "next/navigation";
import { useState } from "react";
import { CommentNudge, RemindPicker } from "@/components/comments/comment-nudge";
import { CommentReactions } from "@/components/comments/comment-reactions";
import { WaitingHome } from "@/components/home/waiting-home";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { WaitingComment } from "@/lib/nudges";

const NOW = Date.parse("2026-12-13T10:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(NOW + h * 3_600_000).toISOString();

const WAITING: WaitingComment[] = [
  { comment_id: "1", kind: "task", task_id: "t1", task_title: "Partition walls – level 2", project_id: "p", project_name: "Valletta Offices", body: "@Mark Camilleri which board size did the client confirm, 600 or 1200 mm?", created_at: ago(52), link: "#", people: "Mark Camilleri", nudged_at: ago(26), nudge_count: 1, remind_at: null, auto_sent_at: null },
  { comment_id: "2", kind: "general", task_id: "t2", task_title: "Chase the tender documents", project_id: null, project_name: null, body: "Did they send the BOQ yet?", created_at: ago(20), link: "#", people: "Tina Vella, John Zammit", nudged_at: null, nudge_count: 0, remind_at: ahead(28), auto_sent_at: null },
  { comment_id: "3", kind: "task", task_id: "t3", task_title: "Fire alarm commissioning", project_id: "p", project_name: "Mosta Clinic", body: "@Tina Vella can you book the inspector for Thursday?", created_at: ago(3), link: "#", people: "Tina Vella", nudged_at: null, nudge_count: 0, remind_at: null, auto_sent_at: null },
  { comment_id: "4", kind: "task", task_id: "t4", task_title: "Lift shaft survey", project_id: "p", project_name: "Valletta Offices", body: "Waiting for the drawings", created_at: ago(2), link: "#", people: "John Zammit", nudged_at: null, nudge_count: 0, remind_at: null, auto_sent_at: null },
];

/** Development-only preview of comment nudges, reminders and the Home card (no database). */
export default function NudgePreview() {
  const [days, setDays] = useState(2);
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <main className="mx-auto grid max-w-md gap-4 px-4 py-6">
      <WaitingHome items={WAITING} nowMs={NOW} />
      <h2 className="text-lg font-semibold">Comments</h2>
      <ul className="grid gap-3">
        <li className="rounded-xl bg-muted/60 px-3 py-2">
          <p className="text-sm font-semibold">Mark Camilleri <span className="text-xs font-normal text-muted-foreground">2d ago</span></p>
          <p className="text-sm">Boards arrive Monday.</p>
          <CommentReactions
            commentId="a"
            kind="task"
            meId="me"
            canReact
            onChanged={() => {}}
            reactions={[
              { emoji: "👍", user_id: "me", name: "Sarah Pullicino" },
              { emoji: "👍", user_id: "t", name: "Tina Vella" },
              { emoji: "🎉", user_id: "j", name: "John Zammit" },
            ]}
          />
          <CommentNudge commentId="a" followup={{ nudged_at: ago(50), nudge_count: 2, remind_at: null, auto_sent_at: null, done_at: null }} canNudge={false} nowMs={NOW} onChanged={() => {}} />
        </li>
        <li className="rounded-xl bg-muted/60 px-3 py-2">
          <p className="text-sm font-semibold">Sarah Pullicino <span className="text-xs font-normal text-muted-foreground">20h ago</span></p>
          <p className="text-sm">@Mark Camilleri which board size did the client confirm?</p>
          <CommentNudge commentId="b" followup={{ nudged_at: null, nudge_count: 0, remind_at: ahead(28), auto_sent_at: null, done_at: null }} canNudge nowMs={NOW} onChanged={() => {}} />
        </li>
      </ul>
      <div className="grid gap-2">
        <div className="flex items-end gap-2">
          <Button variant="outline" size="icon" aria-label="Attach">
            <Paperclip />
          </Button>
          <Textarea rows={2} defaultValue="@Tina Vella can you send the test certificates?" aria-label="Write a comment" />
          <Button size="icon" aria-label="Send">
            <Send />
          </Button>
        </div>
        <RemindPicker value={days} onChange={setDays} />
      </div>
    </main>
  );
}
