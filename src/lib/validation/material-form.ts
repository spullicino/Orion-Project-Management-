/**
 * The material request form's checks, one message per field (shown beside it). Rows left completely
 * empty are ignored; a half-filled row says what's missing.
 */
export function materialFormErrors({ needProject, projectId, items }: { needProject: boolean; projectId: string; items: { name: string; quantity: string }[] }): Record<string, string> {
  const errs: Record<string, string> = {};
  if (needProject && !projectId) errs.project = "Choose the project it's for";
  const filled = items.map((it, i) => ({ it, i })).filter(({ it }) => it.name.trim() || it.quantity.trim());
  if (!filled.length) errs.items = "Add at least one item — what it is and how many.";
  for (const { it, i } of filled) {
    if (!it.name.trim()) errs[`items.${i}.name`] = "Say what the item is.";
    if (!(Number(it.quantity) > 0)) errs[`items.${i}.quantity`] = it.quantity.trim() ? "The quantity must be more than 0." : "Enter how many.";
  }
  return errs;
}
