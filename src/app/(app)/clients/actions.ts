"use server";

import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/** The project record (name + logo) of a customer, made the first time it's needed (database update 0070). Managers. */
export async function ensureCustomerClient(customerId: unknown): Promise<Result<{ clientId: string }>> {
  await requireRole("manager");
  const id = z.string().uuid().safeParse(customerId);
  if (!id.success) return { ok: false, error: "Invalid request" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_client", { p_customer: id.data });
  if (error || !data) return { ok: false, error: error?.message ?? "Couldn't prepare the customer" };
  return { ok: true, data: { clientId: data } };
}
