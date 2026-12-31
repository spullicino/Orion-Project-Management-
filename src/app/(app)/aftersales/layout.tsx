import { AftersalesTabs } from "@/components/aftersales/aftersales-tabs";
import { canManageAftersales } from "@/lib/aftersales-model";
import { requireModule } from "@/lib/modules";

/** Aftersales module: only for people an administrator gave access to (Admin → Modules). */
export default async function AftersalesLayout({ children }: { children: React.ReactNode }) {
  const { profile, level } = await requireModule("aftersales");
  return (
    <>
      <AftersalesTabs canManage={canManageAftersales(profile.role, level)} />
      {children}
    </>
  );
}
