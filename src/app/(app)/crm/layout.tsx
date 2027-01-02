import { requireCrm } from "@/lib/modules";

/** Every CRM page needs the CRM module (database update 0076); the database checks each row too. */
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  await requireCrm();
  return children;
}
