/** Messages are saved cut to their first 200 characters — a body that long may be longer. */
export const BODY_SAVED_LIMIT = 200;

/**
 * Can a notification be ticked off (✓ Mark as read) without opening it? Only when the
 * whole message is already on screen: no files (📎), the saved text isn't cut short,
 * and the text isn't cut by the list's 2-line limit (`clamped`, measured on the phone).
 */
export function wholeMessageShown(n: { body: string | null; files?: number }, clamped: boolean) {
  if ((n.files ?? 0) > 0) return false;
  if ((n.body?.length ?? 0) >= BODY_SAVED_LIMIT) return false;
  return !clamped;
}
