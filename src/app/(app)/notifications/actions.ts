"use server";

import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { getCurrentProfile, requireActiveProfile } from "@/lib/auth/session";
import { emailConfigured } from "@/lib/notify/email";
import { pushConfigured, sendPendingPush } from "@/lib/notify/push";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logBadge, signedInAs, unreadNotificationCount } from "@/lib/data/badges";
import { prefsSchema } from "@/lib/validation/notifications";
import { notificationIndex } from "@/lib/data/notifications";
import { INBOX_DAYS, NOTIFICATIONS_PAGE, notificationFacets, pickCategory, pickNotificationShow } from "@/lib/notify-model";

export type Notification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
  /** Files that came with it (📎) — 0 before database update 0064. */
  files?: number;
  /** Files (not photos) on a daily update (0065). */
  docs?: number;
  /** The project it's about (when there is one and the person can still see it). */
  project?: { name: string; color: string } | null;
  /** Who caused it (null: the system). The Inbox leaves out what you did yourself. */
  actor_id?: string | null;
};

export type NotificationPrefs = {
  push_enabled: boolean;
  email_digest: boolean;
  types: Record<string, boolean>;
  quiet_hours_from: string | null;
  quiet_hours_to: string | null;
};

const fail = (error: string): Result<never> => ({ ok: false, error });
const uuid = z.string().uuid();

export async function loadNotifications(before?: string | null): Promise<Result<Notification[]>> {
  const me = await getCurrentProfile();
  if (!me) return fail("SIGNED_OUT");
  const supabase = await createClient();
  // "*" so this keeps working before database update 0064 adds the file count.
  let q = supabase.from("notifications").select("*, project:projects(name, color)").order("created_at", { ascending: false }).limit(40);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q;
  if (error) return fail(error.message);
  return {
    ok: true,
    data: (data ?? []).map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, read_at: n.read_at, created_at: n.created_at, files: n.files ?? 0, docs: n.docs ?? 0, actor_id: (n as { actor_id?: string | null }).actor_id ?? null, project: (n as unknown as { project?: { name: string; color: string } | null }).project ?? null })),
  };
}

/**
 * The Inbox's notifications (14B): everything from the last 7 days, plus every unread one however old
 * (up to 300). A fixed window, so the Inbox's lists don't depend on how busy the last few days were.
 */
export async function loadInboxNotifications(nowMs: number): Promise<Result<Notification[]>> {
  const me = await getCurrentProfile();
  if (!me) return fail("SIGNED_OUT");
  const supabase = await createClient();
  const since = new Date(nowMs - INBOX_DAYS * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("notifications")
    .select("*, project:projects(name, color)")
    .or(`read_at.is.null,created_at.gte.${since}`)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(300);
  if (error) return fail(error.message);
  return { ok: true, data: (data ?? []).map(toNotification) };
}

const pageSchema = z.object({ show: z.string().nullable(), type: z.string().nullable(), offset: z.number().int().min(0).max(5000) });

/** One page of the Notifications list for a filter, plus how many there are in all ("showing X of Y"). */
export async function loadNotificationsPage(input: z.input<typeof pageSchema>): Promise<Result<{ items: Notification[]; total: number }>> {
  const me = await getCurrentProfile();
  if (!me) return fail("SIGNED_OUT");
  const v = pageSchema.safeParse(input);
  if (!v.success) return fail("Invalid request");
  const supabase = await createClient();
  const index = await notificationIndex(supabase);
  if (index.error) return fail(index.error);
  const { shown } = notificationFacets(index.rows, pickNotificationShow(v.data.show), pickCategory(v.data.type));
  const ids = shown.slice(v.data.offset, v.data.offset + NOTIFICATIONS_PAGE).map((r) => r.id);
  if (!ids.length) return { ok: true, data: { items: [], total: shown.length } };
  const { data, error } = await supabase.from("notifications").select("*, project:projects(name, color)").in("id", ids);
  if (error) return fail(error.message);
  const byId = new Map((data ?? []).map((n) => [n.id as string, toNotification(n)]));
  return { ok: true, data: { items: ids.map((id) => byId.get(id)).filter((n): n is Notification => !!n), total: shown.length } };
}

/** Mark read everything unread in a filter (not just the rows loaded so far). Never touches others. */
export async function markFilterRead(input: { show: string | null; type: string | null }): Promise<Result<number>> {
  await requireActiveProfile();
  const supabase = await createClient();
  const index = await notificationIndex(supabase);
  if (index.error) return fail(index.error);
  const ids = notificationFacets(index.rows, pickNotificationShow(input.show), pickCategory(input.type)).shown.filter((r) => !r.read_at).map((r) => r.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null).in("id", ids.slice(i, i + 200));
    if (error) return fail(error.message);
  }
  return { ok: true, data: ids.length };
}

const toNotification = (n: Record<string, unknown> & { id: string; type: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }): Notification => ({
  id: n.id,
  type: n.type,
  title: n.title,
  body: n.body,
  link: n.link,
  read_at: n.read_at,
  created_at: n.created_at,
  files: (n.files as number | undefined) ?? 0,
  docs: (n.docs as number | undefined) ?? 0,
  actor_id: (n as { actor_id?: string | null }).actor_id ?? null,
  project: (n as unknown as { project?: { name: string; color: string } | null }).project ?? null,
});

export async function loadNotificationCount(): Promise<Result<number>> {
  const me = await getCurrentProfile();
  if (!me) return fail("SIGNED_OUT");
  // Same count as the menu badge and the page's unread rows (see unreadNotificationCount).
  // Anything short of a proven number is a failure: the badge then keeps what it shows.
  const supabase = await createClient();
  const [session, { count, error }] = await Promise.all([signedInAs(supabase, me.id), unreadNotificationCount(supabase)]);
  if (session) return logBadge("notifications", "notifications-refresh", me.id, session), fail(session);
  if (error || count === null) return logBadge("notifications", "notifications-refresh", me.id, error ?? "came back empty"), fail(error ?? "EMPTY");
  return { ok: true, data: count };
}

const mismatchLogged = new Map<string, number>();
const mismatchSchema = z.object({ shown: z.number().int().min(1).max(1000), badge: z.number().int().min(0).max(100_000) });

/**
 * The Notifications page found more unread items on screen than the badge
 * had: write it to the server logs (no data changes) so the gap can be traced.
 */
export async function reportUnreadMismatch(input: z.input<typeof mismatchSchema>): Promise<Result> {
  const me = await getCurrentProfile();
  if (!me) return fail("SIGNED_OUT");
  const v = mismatchSchema.safeParse(input);
  if (!v.success) return fail("Invalid");
  // At most once a minute per person on each server (it's only a log line).
  const last = mismatchLogged.get(me.id) ?? 0;
  if (Date.now() - last < 60_000) return { ok: true };
  mismatchLogged.set(me.id, Date.now());
  logBadge("notifications", "notifications-refresh", me.id, `page shows ${v.data.shown} unread, badge had ${v.data.badge}`);
  return { ok: true };
}

export async function markNotificationsRead(ids: string[] | "all"): Promise<Result> {
  await requireActiveProfile();
  const supabase = await createClient();
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  if (ids !== "all") {
    const parsed = z.array(uuid).max(200).safeParse(ids);
    if (!parsed.success) return fail("Invalid request");
    q = q.in("id", parsed.data);
  }
  const { error } = await q;
  if (error) return fail(error.message);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Settings, and what the server can actually do (pop-ups and email set up?) — so the screen never promises more. */
export async function loadPrefs(): Promise<Result<NotificationPrefs & { pushAvailable: boolean; emailAvailable: boolean; email: string | null }>> {
  const me = await requireActiveProfile();
  const supabase = await createClient();
  const { data } = await supabase.from("notification_preferences").select("*").eq("user_id", me.id).maybeSingle();
  return {
    ok: true,
    data: {
      push_enabled: data?.push_enabled ?? true,
      email_digest: data?.email_digest ?? true,
      types: (data?.types as Record<string, boolean>) ?? {},
      quiet_hours_from: data?.quiet_hours_from?.slice(0, 5) ?? null,
      quiet_hours_to: data?.quiet_hours_to?.slice(0, 5) ?? null,
      pushAvailable: pushConfigured(),
      emailAvailable: emailConfigured(),
      email: me.email ?? null,
    },
  };
}

export async function savePrefs(input: unknown): Promise<Result> {
  const me = await requireActiveProfile();
  const parsed = prefsSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid settings");
  const supabase = await createClient();
  const { error } = await supabase.from("notification_preferences").upsert({ user_id: me.id, ...parsed.data }, { onConflict: "user_id" });
  if (error) return fail(error.message);
  return { ok: true, message: "Notification settings saved" };
}

const subSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(300), auth: z.string().min(8).max(100) }),
});

/** Saves this phone/browser so it can receive push notifications. */
export async function savePushSubscription(sub: unknown, userAgent: string): Promise<Result> {
  const me = await requireActiveProfile();
  const parsed = subSchema.safeParse(sub);
  if (!parsed.success) return fail("This device's push details are invalid.");
  const supabase = await createClient();
  // The same device may have been registered by someone else on a shared phone: move it to this person.
  await createAdminClient().from("push_subscriptions").delete().eq("endpoint", parsed.data.endpoint).neq("user_id", me.id);
  const { error } = await supabase.from("push_subscriptions").upsert(
    { user_id: me.id, endpoint: parsed.data.endpoint, p256dh: parsed.data.keys.p256dh, auth: parsed.data.keys.auth, user_agent: userAgent.slice(0, 300) },
    { onConflict: "endpoint" },
  );
  if (error) return fail(error.message);
  // Turning on a device means they want notifications: make sure the master switch is on too.
  await supabase.from("notification_preferences").upsert({ user_id: me.id, push_enabled: true }, { onConflict: "user_id" });
  return { ok: true };
}

export async function removePushSubscription(endpoint: string): Promise<Result> {
  await requireActiveProfile();
  const supabase = await createClient();
  await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return { ok: true };
}

/** Sends a test notification to the signed-in person (in the app and as a push). */
export async function sendTestNotification(): Promise<Result<{ pushed: number }>> {
  const me = await requireActiveProfile();
  if (!(await rateLimit("invite", `test-push:${me.id}`))) return fail("Please wait a little before testing again.");
  const admin = createAdminClient();
  const { error } = await admin.from("notifications").insert({
    user_id: me.id,
    type: "test",
    title: "Test notification ✅",
    body: "Notifications are working on this device.",
    link: "/notifications",
  });
  if (error) return fail(error.message);
  const res = await sendPendingPush();
  return { ok: true, data: { pushed: res.sent } };
}
