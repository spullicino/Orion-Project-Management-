import { notFound } from "next/navigation";
import { VisitView } from "@/components/aftersales/visit-view";

const nowMs = () => Date.now();

/** Development-only: a job visit with sample data. */
export default async function VisitPreview({ searchParams }: { searchParams: Promise<{ signed?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const signed = (await searchParams).signed === "1";
  const now = nowMs();
  const ago = (min: number) => new Date(now - min * 60000).toISOString();
  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <VisitView
        nowMs={now}
        meId="me"
        meName="Joseph Borg"
        canWork
        isManager
        ticket={{ id: "t1", number: 1042, ref: "OGT-1042", subject: "Fire panel showing fault in zone 3", customer: "Solair Owners Association" }}
        visit={{
          id: "v1", ticket_id: "t1", number: 1, status: signed ? "signed" : "open", version: 1, created_at: ago(140), signed_at: signed ? ago(2) : null,
          customer_name: signed ? "Mario Borg" : null, customer_absent_reason: null, report_file_id: signed ? "f1" : null,
          emailed_at: signed ? ago(1) : null, email_to: signed ? "admin@solair.example" : null, email_error: null,
          work_done: "Found a faulty optical detector in zone 3. Replaced it and tested all detectors in the zone; panel back to normal.",
          reopened_reason: null, people: ["Joseph Borg"], travelMin: 25, onsiteMin: 95, running: !signed,
          logs: [
            { id: "l1", user_id: "me", who: "Joseph Borg", kind: "travel", started_at: ago(140), ended_at: ago(115) },
            { id: "l2", user_id: "me", who: "Joseph Borg", kind: "onsite", started_at: ago(115), ended_at: ago(60) },
            { id: "l3", user_id: "me", who: "Joseph Borg", kind: "pause", started_at: ago(60), ended_at: ago(40) },
            { id: "l4", user_id: "me", who: "Joseph Borg", kind: "onsite", started_at: ago(40), ended_at: signed ? ago(3) : null },
          ],
          materials: [
            { id: "m1", description: "Optical smoke detector", quantity: 1, unit: "pc" },
            { id: "m2", description: "2-core fire cable", quantity: 25, unit: "m" },
          ],
          photos: [], reports: [],
        }}
      />
    </main>
  );
}
