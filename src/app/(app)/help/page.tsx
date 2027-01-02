import type { Metadata } from "next";
import { HelpView } from "@/components/help/help-view";
import { PageHeader } from "@/components/layout/page-header";
import { requireAccount } from "@/lib/auth/session";
import { isStaff } from "@/lib/access/account";
import { HELP_TOPICS, LIMITED_HELP_TOPICS } from "@/lib/help";

export const metadata: Metadata = { title: "Help" };

export default async function HelpPage() {
  const me = await requireAccount();
  // Tender-only / external accounts: only the guides about their own account.
  const topics = isStaff(me) ? HELP_TOPICS : HELP_TOPICS.filter((t) => LIMITED_HELP_TOPICS.includes(t.id));
  return (
    <>
      <PageHeader title="Help" description="Step-by-step guides for every part of Orion Projects." />
      <div className="max-w-3xl">
        <HelpView topics={topics} role={me.role} />
      </div>
    </>
  );
}
