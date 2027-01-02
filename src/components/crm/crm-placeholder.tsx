import { BellRing, Building2, ListChecks, Shapes, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";

/** A CRM part that isn't built yet (Pipeline, Quotes): what it will do, and where to work meanwhile. */
export function CrmPlaceholder({ icon: Icon, title, body, manager }: { icon: LucideIcon; title: string; body: string; manager: boolean }) {
  const links: { href: string; label: string; icon: LucideIcon; text: string }[] = [
    { href: "/clients", label: "Clients & sites", icon: Building2, text: "Accounts, contacts, sites and their timeline" },
    { href: "/crm/follow-ups", label: "Follow-ups", icon: BellRing, text: "Calls and emails to make, by due date" },
    ...(manager ? [{ href: "/crm/data-quality", label: "Data quality", icon: ListChecks, text: "Gaps and duplicates to fix" }] : []),
    { href: "/crm/categories", label: "Work categories", icon: Shapes, text: "ELV, CCTV, fire, MEP… and who owns each" },
  ];
  return (
    <div className="grid max-w-3xl gap-5">
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center" data-crm-placeholder>
          <Icon className="size-10 text-primary" aria-hidden />
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="max-w-md text-muted-foreground">{body}</p>
        </CardContent>
      </Card>
      <ul className="grid gap-2 sm:grid-cols-2">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card p-3 hover:bg-accent/50">
              <l.icon className="size-5 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0">
                <span className="block font-medium">{l.label}</span>
                <span className="block text-sm text-muted-foreground">{l.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
