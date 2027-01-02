import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { isStaff } from "@/lib/access/account";
import { PERMISSION_LABEL, scopeText, valueLimitText } from "@/lib/access/model";
import { requireAccount } from "@/lib/auth/session";
import { loadMyGrants } from "@/lib/data/access";

export const metadata: Metadata = { title: "Tenders" };

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Malta" }).format(new Date(iso));

/**
 * Tenders (placeholder until the tenders module arrives). Everyone can open it — it's the home page of
 * tender-only and external accounts. It lists only the person's own access: no names of Orion staff,
 * clients or projects (their scope is shown by type, not name).
 */
export default async function TendersPage() {
  const me = await requireAccount();
  const grants = await loadMyGrants(me.id);
  const live = grants.ok ? grants.data : [];
  const staff = isStaff(me);
  return (
    <>
      <PageHeader title="Tenders" description="Tenders you work on will appear here." />
      <div className="grid max-w-3xl gap-5">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center" data-tenders-placeholder>
            <FileText className="size-10 text-primary" aria-hidden />
            <h2 className="text-lg font-semibold">Coming soon</h2>
            <p className="max-w-md text-muted-foreground">
              {staff
                ? "The tenders module is being built. Access rights are ready: administrators can already set who will see which tenders and pricing."
                : "Your account is ready. When Orion gives you a tender, it will appear here and you'll get a notification."}
            </p>
          </CardContent>
        </Card>
        {live.length > 0 && (
          <section className="grid gap-2 rounded-xl border bg-card p-4" data-my-access>
            <h2 className="font-semibold">Your access</h2>
            <ul className="grid gap-1 text-sm">
              {live.map((g) => (
                <li key={g.id}>
                  {PERMISSION_LABEL[g.permission]} · {g.scope_type === "module" ? scopeText("module", g.scope_id) : scopeText(g.scope_type, g.scope_id).replace(/ [0-9a-f-]{8,}.*$/i, "")}
                  {valueLimitText(g.max_value) && ` · ${valueLimitText(g.max_value)}`}
                  {g.expires_at ? ` · until ${day(g.expires_at)}` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
