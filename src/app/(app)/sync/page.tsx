import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { SyncCentre } from "@/components/sync/sync-centre";
import { requireActiveProfile } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sync Centre" };

/** Everything saved on this device that hasn't reached the server yet — only ever the signed-in person's own. */
export default async function SyncPage() {
  await requireActiveProfile();
  return (
    <>
      <PageHeader
        title="Sync Centre"
        description="Punches, visit changes, daily updates and material requests saved on this device. They send by themselves when there's signal — here you can see each one, send now, or sort out anything that needs you."
      />
      <SyncCentre />
    </>
  );
}
