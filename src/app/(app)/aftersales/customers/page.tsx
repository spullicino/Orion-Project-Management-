import { redirect } from "next/navigation";

/** The client list moved to Clients & sites (/clients) — old links still work. */
export default async function OldCustomers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
  redirect(`/clients${q.size ? `?${q}` : ""}`);
}
