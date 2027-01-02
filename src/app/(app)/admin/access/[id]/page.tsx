import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessPerson } from "@/components/access/access-person";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { requireRole } from "@/lib/auth/session";
import { loadAccessAdmin } from "@/lib/data/access";

export const metadata: Metadata = { title: "Access rights" };

/** Administrators: one person's account type, permission grid and history. */
export default async function AccessPersonPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole("admin");
  const { id } = await params;
  const res = await loadAccessAdmin();
  const person = res.ok ? res.data.people.find((p) => p.id === id) : undefined;
  if (res.ok && !person) notFound();
  return (
    <>
      <Link href="/admin/access" className="mb-2 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Access rights
      </Link>
      <PageHeader title={person?.name ?? "Access rights"} description={person?.email} />
      {!res.ok ? <DatabaseUpdateNotice isAdmin /> : <AccessPerson person={person!} data={res.data} isMe={me.id === id} />}
    </>
  );
}
