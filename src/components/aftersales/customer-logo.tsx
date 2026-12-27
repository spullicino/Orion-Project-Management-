"use client";

import { ensureCustomerClient } from "@/app/(app)/clients/actions";
import { LogoUpload } from "@/components/clients/clients-manager";

/** The customer's logo on its projects' client links and exports (managers). */
export function CustomerLogo({ customerId, clientId, name, src }: { customerId: string; clientId: string | null; name: string; src: string | null }) {
  return (
    <div className="grid gap-1">
      <p className="text-sm font-medium">Logo on client links and Gantt exports</p>
      <LogoUpload
        client={{ id: clientId, name }}
        src={src}
        ensure={async () => {
          const res = await ensureCustomerClient(customerId);
          return res.ok ? res.data!.clientId : null;
        }}
      />
    </div>
  );
}
