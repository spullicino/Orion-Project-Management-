/**
 * Search text the way people type it: lower case, accents and punctuation ignored, every word must
 * appear somewhere (any order, part of a word is enough). "cable twin", "twin cable" and "twin" all
 * find "Twin & earth cable 2.5mm".
 */
export function normalizeSearch(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // accents
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "") // zero-width characters (pasted / phone keyboards)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, " ") // &, -, /, non-breaking spaces… are just gaps
    .replace(/(^|\s)\.+|\.+(\s|$)/g, " ") // a full stop only counts inside a number (2.5mm)
    .trim()
    .replace(/\s+/g, " ");
}

/** The search box's words (empty when nothing worth searching for was typed). */
export const searchWords = (query: string): string[] => (normalizeSearch(query) ? normalizeSearch(query).split(" ") : []);

/** Does `text` contain every word? A word also matches across a gap ("2.5 mm" finds "2.5mm", "t e" finds "T&E"). */
export function matchesWords(text: string, words: string[]): boolean {
  if (!words.length) return true;
  const hay = normalizeSearch(text);
  const tight = hay.replace(/ /g, "");
  return words.every((w) => hay.includes(w) || tight.includes(w));
}
