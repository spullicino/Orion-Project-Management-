"use client";

import { Send, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { withdrawRequest } from "@/app/(app)/access/actions";
import { requestText } from "@/components/access/access-admin";
import { AccessForm, type Option } from "@/components/access/access-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AccessRequest } from "@/lib/data/access";

const STATUS: Record<AccessRequest["status"], string> = { pending: "Waiting for an administrator", approved: "Approved", rejected: "Not approved", withdrawn: "Withdrawn" };
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Malta" }).format(new Date(iso));

export function MyAccessRequests({ requests, people, clients, projects, categories = [], tenders = [], names }: { requests: AccessRequest[]; people: Option[]; clients: Option[]; projects: Option[]; categories?: Option[]; tenders?: Option[]; names: Record<string, string> }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <section className="grid gap-3" data-my-access-requests>
      <div>
        <Button onClick={() => setAsking(true)} data-access-ask>
          <Send aria-hidden /> Ask for access
        </Button>
      </div>
      <ul className="grid gap-2">
        {requests.map((r) => (
          <li key={r.id} className="grid gap-2 rounded-xl border bg-card p-4" data-access-request={r.id}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">For {names[(r.for_user ?? r.for_team)!] ?? "a team"}</span>
              <Badge variant={r.status === "pending" ? "default" : "secondary"}>{STATUS[r.status]}</Badge>
              <span className="ml-auto text-xs text-muted-foreground">{day(r.created_at)}</span>
            </div>
            <p className="text-sm">{requestText(r, names)}</p>
            <p className="text-sm text-muted-foreground">“{r.reason}”</p>
            {r.decision_note && <p className="text-sm text-muted-foreground">Administrator&apos;s note: {r.decision_note}</p>}
            {r.status === "pending" && (
              <div>
                <Button
                  variant="outline"
                  disabled={busy === r.id}
                  onClick={async () => {
                    setBusy(r.id);
                    const res = await withdrawRequest(r.id);
                    setBusy(null);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success("Request withdrawn");
                    router.refresh();
                  }}
                >
                  <Undo2 aria-hidden /> Withdraw
                </Button>
              </div>
            )}
          </li>
        ))}
        {!requests.length && <li className="rounded-xl border bg-card p-6 text-center text-muted-foreground">You haven&apos;t asked for any access yet.</li>}
      </ul>
      {asking && <AccessForm mode="ask" onClose={() => setAsking(false)} people={people} teams={[]} clients={clients} projects={projects} categories={categories} tenders={tenders} />}
    </section>
  );
}
