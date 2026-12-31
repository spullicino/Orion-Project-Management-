/**
 * The Daily Update's unsent draft, kept on this phone per project: opening the form for project B never
 * shows what was typed for project A. ("" = no project chosen yet; "__other__" = an other job.)
 */
import { isBlankNeed, type NeedRow } from "./materials-needed";

export type DailyDraft = {
  workDone: string;
  hours: string;
  issues: string;
  needs: NeedRow[];
  /** Other job only. */
  jobName?: string;
  jobLocation?: string;
  ticketId?: string;
};

/** Before Prompt 11B there was one draft for every project. */
export const LEGACY_DRAFT_KEY = "orion:daily-draft";
export const draftKey = (projectId: string) => `orion:daily-draft:${projectId || "none"}`;

export const emptyDraft = (): DailyDraft => ({ workDone: "", hours: "", issues: "", needs: [] });

/** Anything worth keeping (or asking about before it's thrown away)? */
export function draftHasContent(d: Partial<DailyDraft> | null | undefined): boolean {
  if (!d) return false;
  return !!(d.workDone?.trim() || d.hours?.trim() || d.issues?.trim() || d.jobName?.trim() || d.jobLocation?.trim() || d.ticketId || (d.needs ?? []).some((r) => r && !isBlankNeed(r)));
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function parse(raw: string | null): DailyDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<DailyDraft> | null;
    if (!d || typeof d !== "object") return null;
    return {
      workDone: typeof d.workDone === "string" ? d.workDone : "",
      hours: typeof d.hours === "string" ? d.hours : "",
      issues: typeof d.issues === "string" ? d.issues : "",
      needs: Array.isArray(d.needs) ? d.needs.filter((r) => r && typeof r.name === "string" && typeof r.key === "string" && typeof r.quantity === "string" && !isBlankNeed(r)) : [],
      jobName: typeof d.jobName === "string" ? d.jobName : "",
      jobLocation: typeof d.jobLocation === "string" ? d.jobLocation : "",
      ticketId: typeof d.ticketId === "string" ? d.ticketId : "",
    };
  } catch {
    return null;
  }
}

/**
 * This project's draft. The old shared draft (before 11B) is handed to the first project opened with
 * no draft of its own, then removed, so it shows up once, not on every project.
 */
export function loadDraft(store: Store, projectId: string): DailyDraft | null {
  const own = parse(store.getItem(draftKey(projectId)));
  if (own) return own;
  const legacy = parse(store.getItem(LEGACY_DRAFT_KEY));
  if (!legacy) return null;
  store.removeItem(LEGACY_DRAFT_KEY);
  if (!draftHasContent(legacy)) return null;
  store.setItem(draftKey(projectId), JSON.stringify(legacy));
  return legacy;
}

/** Saves (or, when empty, removes) this project's draft. */
export function saveDraft(store: Store, projectId: string, d: DailyDraft) {
  if (draftHasContent(d)) store.setItem(draftKey(projectId), JSON.stringify({ ...d, needs: d.needs.filter((r) => !isBlankNeed(r)) }));
  else store.removeItem(draftKey(projectId));
}

export function clearDraft(store: Store, projectId: string) {
  store.removeItem(draftKey(projectId));
}

/** Hours as typed ("8", "7.5", "7,5"): null when blank, NaN when it isn't a number of hours from 0 to 24. */
export function parseHours(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  if (!/^\d{1,2}([.,]\d{1,2})?$/.test(t)) return Number.NaN;
  const h = Number(t.replace(",", "."));
  return h >= 0 && h <= 24 ? h : Number.NaN;
}

/** The Post bar's line: what's still needed, or "Ready to post" with what's going. */
export function postStatus(q: { missing: string[]; photos: number; files: number; requests: number; preparing: number }): { ready: boolean; text: string } {
  if (q.preparing) return { ready: false, text: `Preparing ${q.preparing} ${q.preparing === 1 ? "photo" : "photos"}…` };
  const going = [
    q.photos ? `${q.photos} ${q.photos === 1 ? "photo" : "photos"}` : "",
    q.files ? `${q.files} ${q.files === 1 ? "file" : "files"}` : "",
    q.requests ? `${q.requests} material ${q.requests === 1 ? "request" : "requests"}` : "",
  ].filter(Boolean);
  if (q.missing.length) return { ready: false, text: `Still needed: ${q.missing.join(", ")}` };
  return { ready: true, text: ["Ready to post", ...going].join(" · ") };
}

/** "work done, hours, 2 materials, 1 photo" — what a draft holds, for the project-switch question. */
export function draftParts(d: Partial<DailyDraft>, photos = 0, files = 0): string[] {
  const needs = (d.needs ?? []).filter((r) => !isBlankNeed(r)).length;
  return [
    d.jobName?.trim() ? "the job" : "",
    d.workDone?.trim() ? "work done" : "",
    d.hours?.trim() ? "hours" : "",
    d.issues?.trim() ? "issues" : "",
    needs ? `${needs} ${needs === 1 ? "material" : "materials"}` : "",
    photos ? `${photos} ${photos === 1 ? "photo" : "photos"}` : "",
    files ? `${files} ${files === 1 ? "file" : "files"}` : "",
  ].filter(Boolean);
}

/** "a, b and c" */
export const listJoin = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
