import "server-only";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cache } from "react";
import { maybeBootstrapAdmin } from "@/lib/auth/bootstrap";
import { isStaff, LIMITED_HOME } from "@/lib/access/account";
import { hasRole } from "@/lib/auth/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { AppRole, Profile } from "@/types/database";

export type SessionState = {
  userId: string | null;
  email: string | null;
  profile: Profile | null;
  /** Why a signed-in user has no profile (shown on /account-problem). */
  problem: string | null;
  /** Newest "What's new" entry this person has seen (kept on their account). */
  whatsNewSeen?: string | null;
};

/**
 * Creates the profile row for a signed-in user who doesn't have one — e.g. an
 * account created before the database tables were loaded. Uses the secret key,
 * but only ever for the caller's own, already-authenticated user id.
 */
async function repairMissingProfile(userId: string): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data: existing, error: readError } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (readError) return `Profiles table could not be read: ${readError.message}`;
    if (existing) return "Your profile exists but could not be loaded with your sign-in (database permissions).";

    const { data: authUser, error: userError } = await admin.auth.admin.getUserById(userId);
    if (userError || !authUser.user?.email) return `Your sign-in account could not be found: ${userError?.message ?? "no email"}`;
    const meta = (authUser.user.user_metadata ?? {}) as Record<string, string | undefined>;
    const full = meta.full_name ?? meta.name ?? "";
    const { error: insertError } = await admin.from("profiles").insert({
      id: userId,
      email: authUser.user.email,
      first_name: (meta.first_name ?? meta.given_name ?? full.split(" ")[0] ?? "").slice(0, 80),
      last_name: (meta.last_name ?? meta.family_name ?? full.split(" ").slice(1).join(" ")).slice(0, 80),
      avatar_url: meta.avatar_url ?? meta.picture ?? null,
      role: "basic",
      status: "pending",
    });
    if (insertError) return `Your profile could not be created: ${insertError.message}`;
    await maybeBootstrapAdmin({ id: userId, email: authUser.user.email });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export const PORTAL_USER = "portal";

/** Who is signed in, and their profile. Cached per request. */
export const getSessionState = cache(async (): Promise<SessionState> => {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub && claimsError && isAuthRetryableFetchError(claimsError)) {
    // Don't treat a dropped connection as "signed out" (that would send people to the login page).
    throw new Error("We couldn't reach the server to check your sign-in. Please check your connection and try again.");
  }
  const userId = claims?.claims?.sub ?? null;
  const email = (claims?.claims?.email as string | undefined) ?? null;
  const meta = (claims?.claims?.user_metadata ?? {}) as Record<string, unknown>;
  const whatsNewSeen = typeof meta.whats_new_seen === "string" ? meta.whats_new_seen : null;
  if (!userId) return { userId: null, email: null, profile: null, problem: null };

  const load = () => supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  let { data, error } = await load();
  if (data) return { userId, email, profile: data, problem: null, whatsNewSeen };
  // Customers signed in to the Aftersales portal have no staff profile (and never get one).
  if (meta.portal === true) return { userId, email, profile: null, problem: PORTAL_USER };

  const problem = error ? `Could not load your profile: ${error.message}` : await repairMissingProfile(userId);
  if (!problem) {
    ({ data, error } = await load());
    if (data) return { userId, email, profile: data, problem: null };
  }
  return { userId, email, profile: null, problem: problem ?? error?.message ?? "Your profile could not be loaded." };
});

/**
 * The signed-in STAFF member's profile, or null. Tender-only / external accounts get null here, so every
 * existing action treats them as signed out (database update 0075 refuses them too). Use getCurrentAccount()
 * only in the few places they may use (notifications, profile).
 */
export async function getCurrentProfile(): Promise<Profile | null> {
  const profile = (await getSessionState()).profile;
  return profile && isStaff(profile) ? profile : null;
}

/** Any signed-in account's profile (staff, tender-only or external), or null. */
export async function getCurrentAccount(): Promise<Profile | null> {
  return (await getSessionState()).profile;
}

/**
 * Requires a signed-in, approved account of any type (staff, tender-only, external); otherwise redirects.
 * Only for the places everyone may open: Tenders, Notifications, Profile, Help, and the app layout.
 */
export async function requireAccount(): Promise<Profile> {
  const state = await getSessionState();
  if (!state.userId) redirect("/login");
  // Signed in but no profile: never send back to /login (that would loop).
  if (!state.profile) redirect(state.problem === PORTAL_USER ? "/portal" : "/account-problem");
  if (state.profile.status !== "active") redirect("/pending");
  return state.profile;
}

/**
 * Requires a signed-in, approved STAFF member; otherwise redirects. Every page and action uses this by
 * default, so tender-only / external people can't open anything else (they go to Tenders).
 */
export async function requireActiveProfile(): Promise<Profile> {
  const profile = await requireAccount();
  if (!isStaff(profile)) redirect(LIMITED_HOME);
  return profile;
}

/** Requires at least the given level; otherwise sends the user home. */
export async function requireRole(minimum: AppRole): Promise<Profile> {
  const profile = await requireActiveProfile();
  if (!hasRole(profile.role, minimum)) redirect("/home?denied=1");
  return profile;
}
