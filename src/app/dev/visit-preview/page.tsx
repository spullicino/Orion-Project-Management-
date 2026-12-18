import { notFound } from "next/navigation";
import { VisitView } from "@/components/aftersales/visit-view";
import { VisitsSection } from "@/components/aftersales/visits-section";

const nowMs = () => Date.now();

/** Development-only: a job visit with sample data (?signed=1, ?remote=1, ?section=1 for the list on a ticket). */
export default async function VisitPreview({ searchParams }: { searchParams: Promise<{ signed?: string; remote?: string; section?: string; idle?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const q = await searchParams;
  const signed = q.signed === "1";
  const remote = q.remote === "1";
  const now = nowMs();
  const ago = (min: number) => new Date(now - min * 60000).toISOString();
  if (q.section === "1") {
    const base = { version: 1, signed_at: null, customer_absent_reason: null, report_file_id: null, emailed_at: null, email_to: null, email_error: null, people: ["Joseph Borg"], travelMin: 0, running: false };
    return (
      <main className="mx-auto max-w-2xl px-4 py-6">
        <VisitsSection
          ticketId="t1"
          ticketNumber={1042}
          canWork
          visits={[
            { ...base, id: "a", number: 1, status: "signed", mode: "onsite", remote_method: null, created_at: ago(3 * 1440), customer_name: "Mario Borg", travelMin: 25, onsiteMin: 95, remoteMin: 0, emailed_at: ago(3 * 1440), email_to: "admin@solair.example" },
            { ...base, id: "b", number: 2, status: "signed", mode: "remote", remote_method: "phone", created_at: ago(1440), customer_name: "Ms Camilleri", onsiteMin: 0, remoteMin: 20, emailed_at: ago(1440), email_to: "admin@solair.example" },
            { ...base, id: "c", number: 3, status: "open", mode: "remote", remote_method: "remote_desktop", created_at: ago(20), customer_name: null, onsiteMin: 0, remoteMin: 15, running: true },
          ]}
        />
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <VisitView
        nowMs={now}
        meId="me"
        meName="Joseph Borg"
        canWork
        isManager
        ticket={{ id: "t1", number: 1042, ref: "OGT-1042", subject: remote ? "Calls not coming through on the PBX" : "Fire panel showing fault in zone 3", customer: "Solair Owners Association" }}
        visit={{
          id: "v1", ticket_id: "t1", number: 1, status: signed ? "signed" : "open", version: 1,
          mode: remote ? "remote" : "onsite", remote_method: remote ? "remote_desktop" : null, remote_ref: remote ? "AnyDesk 482 119 305" : null, remoteMin: remote ? 40 : 0, created_at: ago(140), signed_at: signed ? ago(2) : null,
          customer_name: signed ? (remote ? "Ms Camilleri" : "Mario Borg") : null, customer_absent_reason: null, report_file_id: signed ? "f1" : null,
          emailed_at: signed ? ago(1) : null, email_to: signed ? "admin@solair.example" : null, email_error: null,
          work_done: remote ? "Logged in over AnyDesk, reset the PBX SIP trunk and tested incoming and outgoing calls with the client." : "Found a faulty optical detector in zone 3. Replaced it and tested all detectors in the zone; panel back to normal.",
          reopened_reason: null, people: ["Joseph Borg"], travelMin: 25, onsiteMin: 95, running: !signed,
          logs: remote ? [
            { id: "r1", user_id: "me", who: "Joseph Borg", manual: true, kind: "remote", started_at: ago(26 * 60), ended_at: ago(26 * 60 - 25) },
            { id: "r2", user_id: "me", who: "Joseph Borg", manual: false, kind: "remote", started_at: ago(15), ended_at: signed || q.idle === "1" ? ago(3) : null },
          ] : [
            { id: "l1", user_id: "me", who: "Joseph Borg", manual: false, kind: "travel", started_at: ago(140), ended_at: ago(115) },
            { id: "l2", user_id: "me", who: "Joseph Borg", manual: false, kind: "onsite", started_at: ago(115), ended_at: ago(60) },
            { id: "l3", user_id: "me", who: "Joseph Borg", manual: false, kind: "pause", started_at: ago(60), ended_at: ago(40) },
            { id: "l4", user_id: "me", who: "Joseph Borg", manual: false, kind: "onsite", started_at: ago(40), ended_at: signed ? ago(3) : null },
          ],
          materials: remote ? [] : [
            { id: "m1", description: "Optical smoke detector", quantity: 1, unit: "pc" },
            { id: "m2", description: "2-core fire cable", quantity: 25, unit: "m" },
          ],
          photos: [], reports: [],
        }}
      />
    </main>
  );
}
