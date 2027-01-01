import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Landing } from "@/components/landing/landing";
import { getSessionState } from "@/lib/auth/session";

const TITLE = "Orion Projects — Every project, crew and client. One clear day.";
const DESCRIPTION =
  "Orion Group's project app: plan work, dispatch crews, track Aftersales tickets and materials, share site photos and log time — from site to office.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: false },
  openGraph: { type: "website", siteName: "Orion Projects", title: TITLE, description: DESCRIPTION, locale: "en_MT" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

/** Signed out: the Orion Projects landing page with sign-in. Signed in: straight to Today. */
export default async function Index() {
  const state = await getSessionState().catch(() => null);
  if (state?.userId) redirect("/home");
  // Saved sign-in but the server couldn't be reached: let the app show "couldn't connect" instead.
  if (!state && (await cookies()).getAll().some((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name) && c.value)) redirect("/home");
  return <Landing />;
}
