/**
 * Account types (database update 0075): staff (everyone today), tender-only specialists and external / JV
 * people. Pure, so it can be tested. The database enforces it: app.is_active() and app.current_role() only
 * answer for staff, so a non-staff account can't read staff data whatever the screens do.
 */
import type { Profile } from "@/types/database";

export type AccountKind = "staff" | "tender_only" | "external";

export const ACCOUNT_KINDS: { value: AccountKind; label: string; description: string }[] = [
  { value: "staff", label: "Staff", description: "Orion staff: the app as their level and modules allow." },
  { value: "tender_only", label: "Tender-only", description: "A specialist who only sees the tenders they're given — nothing else of Orion." },
  { value: "external", label: "External / JV", description: "Someone outside Orion (joint venture, partner) on given tenders only. Access always ends." },
];
export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = Object.fromEntries(ACCOUNT_KINDS.map((k) => [k.value, k.label])) as Record<AccountKind, string>;

/** Before database update 0075 there's no column: everyone is staff. */
export const accountKind = (p: Pick<Profile, "account_kind"> | null | undefined): AccountKind => p?.account_kind ?? "staff";
export const isStaff = (p: Pick<Profile, "account_kind"> | null | undefined) => accountKind(p) === "staff";

/**
 * Pickers and "everyone" lists: staff only. Administrators can read every profile, but tender-only /
 * external people can't be put on projects, tasks, visits, chats, messages or modules (0075 refuses it).
 * Works before 0075 too (no column = staff).
 */
export const keepStaff = <T,>(rows: T[] | null | undefined): T[] => (rows ?? []).filter((r) => isStaff(r as Pick<Profile, "account_kind">));

/** The only places a tender-only / external person can open. Everything else sends them to Tenders. */
export const LIMITED_HOME = "/tenders";
export const LIMITED_PATHS = ["/tenders", "/notifications", "/profile", "/help"];
export const limitedPathAllowed = (path: string) => LIMITED_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

/** The page being opened, set by the proxy (so the browser can't fake it) and read by the app layout. */
export const PATH_HEADER = "x-orion-path";

/** Their pages are never saved on the device (the service worker reads this marker). */
export const NO_OFFLINE_META = { name: "orion-offline", content: "off" } as const;
/** Tender and pricing pages: never saved on the device, without wiping staff's other offline pages. */
export const SKIP_OFFLINE_META = { name: "orion-offline", content: "skip" } as const;
