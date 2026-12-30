/**
 * How wide a page's content may get on a computer (phones are always full width).
 * - wide: work surfaces (project views, Schedule, lists) — fluid up to 1600px.
 * - default: everything else — the 1152px column. Forms, settings, Help and
 *   notifications narrow themselves further inside the page (max-w-3xl).
 */
export type PageWidth = "wide" | "default";

const WIDE: RegExp[] = [
  // A project: every tab, so the header and tabs don't jump when switching. Settings narrows itself.
  /^\/projects\/(?!new(?:\/|$))[^/]+(?:\/|$)/,
  /^\/schedule(?:\/|$)/,
  /^\/materials(?:\/|$)/,
  /^\/aftersales\/maintenance\/?$/,
  /^\/aftersales\/customers\/?$/,
];

export function pageWidth(pathname: string): PageWidth {
  return WIDE.some((r) => r.test(pathname)) ? "wide" : "default";
}

export const PAGE_WIDTH_CLASS: Record<PageWidth, string> = {
  wide: "max-w-[1600px]",
  default: "max-w-6xl",
};
