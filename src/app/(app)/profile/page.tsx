import type { Metadata } from "next";
import { SignOutButton } from "@/components/pwa/sign-out-button";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationSettings } from "@/components/notifications/notification-settings";
import { AvatarUpload } from "@/components/profile/avatar-upload";
import { InstallCard } from "@/components/pwa/install-card";
import { SyncProfileCard } from "@/components/sync/sync-centre";
import { ProfileForm } from "@/components/profile/profile-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { hasRole, ROLE_LABEL, ROLES } from "@/lib/auth/roles";
import { ACCOUNT_KINDS, accountKind, isStaff } from "@/lib/access/account";
import { requireAccount } from "@/lib/auth/session";
import { getModuleLevel } from "@/lib/modules";
import { loadPrefs } from "@/app/(app)/notifications/actions";
import { resolveAvatarUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const profile = await requireAccount();
  const supabase = await createClient();
  const [[avatarUrl], prefs, attendance, aftersales] = await Promise.all([
    resolveAvatarUrls(supabase, [profile.avatar_url]),
    loadPrefs(),
    getModuleLevel(profile, "attendance"),
    getModuleLevel(profile, "aftersales"),
  ]);
  // My employment details (Time & Attendance; database update 0044). Read only here.
  const [employment, idCard] = attendance
    ? await Promise.all([
        supabase.from("ta_employees").select("employee_no, position, start_date, daily_hours, work_days, annual_leave_hours").eq("user_id", profile.id).maybeSingle().then((r) => (r.error ? null : r.data)),
        supabase.rpc("my_id_card_no").then((r) => (r.error ? null : r.data)),
      ])
    : [null, null];
  const roleInfo = ROLES.find((r) => r.value === profile.role);
  const staff = isStaff(profile);
  const kind = ACCOUNT_KINDS.find((k) => k.value === accountKind(profile));

  return (
    <>
      <PageHeader title="Your profile" />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle>Your details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            <AvatarUpload profile={profile} avatarUrl={avatarUrl} />
            <ProfileForm profile={profile} />
          </CardContent>
        </Card>

        <div className="grid content-start gap-5">
          {employment && (
            <Card>
              <CardHeader>
                <CardTitle>Employment</CardTitle>
                <CardDescription>Kept by HR. Ask them if something is wrong.</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  {[
                    ["Employee no.", employment.employee_no],
                    ["Position", employment.position],
                    ["Started", employment.start_date ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${employment.start_date}T12:00:00Z`)) : null],
                    ["ID card no.", idCard],
                    [
                      "Working hours",
                      `${Number(employment.daily_hours)} h a day · ${(employment.work_days as number[]).map((d) => ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]).join(", ")}`,
                    ],
                    ["Annual leave", `${Number(employment.annual_leave_hours)} hours a year`],
                  ]
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k as string} className="contents">
                        <dt className="text-muted-foreground">{k}</dt>
                        <dd className="font-medium">{v}</dd>
                      </div>
                    ))}
                </dl>
              </CardContent>
            </Card>
          )}
          {prefs.ok && prefs.data && <NotificationSettings initial={prefs.data} pushAvailable={prefs.data.pushAvailable} emailAvailable={prefs.data.emailAvailable} email={prefs.data.email} />}
          <Card>
            <CardHeader>
              <CardTitle>{staff ? "Your role" : "Your account"}</CardTitle>
              <CardDescription>{staff ? roleInfo?.description : kind?.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Badge className="text-sm" data-account-kind={accountKind(profile)}>{staff ? ROLE_LABEL[profile.role] : kind?.label}</Badge>
            </CardContent>
          </Card>

          {/* Tender-only / external accounts keep nothing on the device, so no Sync Centre for them. */}
          {staff && <SyncProfileCard />}

          {staff && (hasRole(profile.role, "technician") || !!aftersales) && (
            <section aria-labelledby="tpl-card-h" className="grid gap-3 rounded-xl border bg-card p-5" data-templates-profile>
              <div>
                <h2 id="tpl-card-h" className="font-semibold">
                  Templates
                </h2>
                <p className="text-sm text-muted-foreground">Your own and the company&apos;s starting points for tasks, tickets, daily updates and material requests{hasRole(profile.role, "manager") ? " — and projects" : ""}.</p>
              </div>
              <Button asChild variant="outline">
                <Link href="/templates">Open Templates</Link>
              </Button>
            </section>
          )}

          <InstallCard />

          <Card>
            <CardHeader>
              <CardTitle>Appearance</CardTitle>
            </CardHeader>
            <CardContent>
              <ThemeToggle />
            </CardContent>
          </Card>

          <SignOutButton />
          <p className="text-center text-xs text-muted-foreground">
            App version {(process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev").slice(0, 7)}
          </p>
        </div>
      </div>
    </>
  );
}
