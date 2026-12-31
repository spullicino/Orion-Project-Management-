import type { z } from "zod";

/**
 * A Zod error as one message per field ("items.0.quantity" → "Enter a quantity"), so a form can show
 * each one beside its field — the same words the server would answer with.
 */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
