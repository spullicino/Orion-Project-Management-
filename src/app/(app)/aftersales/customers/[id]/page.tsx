import { redirect } from "next/navigation";

/** Client pages moved to Clients & sites (/clients/<id>) — old links (notifications, search, bookmarks) still work. */
export default async function OldCustomer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const q = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
  redirect(`/clients/${encodeURIComponent(id)}${q.size ? `?${q}` : ""}`);
}
