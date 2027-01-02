/** The kinds of standard wording in the quote terms library (0081), with the builder's text box each fills. */
export const TERM_KIND_LABEL: Record<"intro" | "scope" | "terms" | "exclusions" | "assumptions" | "payment_terms", string> = {
  intro: "Introduction",
  scope: "Scope of works",
  exclusions: "Exclusions",
  assumptions: "Assumptions",
  payment_terms: "Payment terms",
  terms: "Terms and conditions",
};
/** Insert library wording into a text box: added on a new paragraph, never replacing what's there. */
export function insertTerms(current: string | null | undefined, body: string): string {
  const now = (current ?? "").replace(/\s+$/, "");
  if (!now) return body.trim();
  if (now.includes(body.trim())) return now;
  return `${now}\n\n${body.trim()}`;
}
