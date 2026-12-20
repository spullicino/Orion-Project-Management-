import { redirect } from "next/navigation";

/** The Schedule moved to the top bar (📅) — old links (e.g. in notifications) still work. */
export default async function OldSchedule({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
  redirect(`/schedule${q.size ? `?${q}` : ""}`);
}
