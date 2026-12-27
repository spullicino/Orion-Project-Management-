"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

const combineSchema = z.object({
  client: z.string().uuid(),
  customer: z.string().uuid().nullable(),
  addContact: z.boolean(),
});

const MISSING = "Database update 0069 hasn't been run yet — ask your administrator.";

function friendly(message: string) {
  if (/combine_client|uncombine_client/.test(message) && /function|schema cache/i.test(message)) return MISSING;
  return message;
}

/** Same company (customer = an Aftersales customer) or a new Aftersales customer from the client (customer = null). Admins only. */
export async function combineClient(input: unknown): Promise<Result<{ customer: string }>> {
  await requireRole("admin");
  const parsed = combineSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("combine_client", { p_client: parsed.data.client, p_customer: parsed.data.customer, p_add_contact: parsed.data.addContact });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/clients");
  revalidatePath("/clients/combine");
  return { ok: true, data: { customer: data as string }, message: parsed.data.customer ? "Combined" : "Aftersales customer made" };
}

/** Undo: the client and the customer are kept, just no longer linked. Admins only. */
export async function uncombineClient(clientId: unknown): Promise<Result> {
  await requireRole("admin");
  const id = z.string().uuid().safeParse(clientId);
  if (!id.success) return { ok: false, error: "Invalid request" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("uncombine_client", { p_client: id.data });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/clients");
  revalidatePath("/clients/combine");
  return { ok: true, message: "Separated" };
}
