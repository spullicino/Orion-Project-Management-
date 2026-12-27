import { Boxes, Building2, CalendarDays, Headset, ChevronRight, CircleHelp, Package, ListChecks, NotebookTabs, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { SignOutButton } from "@/components/pwa/sign-out-button";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationSettings } from "@/components/notifications/notification-settings";
import { AvatarUpload } from "@/components/profile/avatar-upload";
import { InstallCard } from "@/components/pwa/install-card";
import { ProfileForm } from "@/components/profile/profile-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, ROLE_LABEL, ROLES } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { getModuleLevel } from "@/lib/modules";
import { loadPrefs } from "@/app/(app)/notifications/actions";
import { resolveAvatarUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const profile = await requireActiveProfile();
  const supabase = await createClient();
  const [[avatarUrl], prefs, aftersales, attendance] = await Promise.all([
    resolveAvatarUrls(supabase, [profile.avatar_url]),
    loadPrefs(),
    getModuleLevel(profile, "aftersales"),
    getModuleLevel(profile, "attendance"),
  ]);
  // My employment details (Time & Attendance; database update 0044). Read only here.
  const [employment, idCard] = attendance
    ? await Promise.all([
        supabase.from("ta_employees").select("employee_no, position, start_date, daily_hours, work_days, annual_leave_hours").eq("user_id", profile.id).maybeSingle().then((r) => (r.error ? null : r.data)),
        supabase.rpc("my_id_card_no").then((r) => (r.error ? null : r.data)),
      ])
    : [null, null];
  const roleInfo = ROLES.find((r) => r.value === profile.role);

  return (
    <>
      <PageHeader title="Your profile" />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle>Personal details</CardTitle>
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
          {prefs.ok && prefs.data && <NotificationSettings initial={prefs.data} pushAvailable={prefs.data.pushAvailable} />}
          <Card>
            <CardHeader>
              <CardTitle>Your access level</CardTitle>
              <CardDescription>{roleInfo?.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Badge className="text-sm">{ROLE_LABEL[profile.role]}</Badge>
            </CardContent>
          </Card>

          <InstallCard />

          <Card>
            <CardHeader>
              <CardTitle>Appearance</CardTitle>
            </CardHeader>
            <CardContent>
              <ThemeToggle />
            </CardContent>
          </Card>

          {[
            { href: "/aftersales", label: "Aftersales (support tickets)", icon: Headset, show: !!aftersales },
            { href: "/my-tasks", label: "My Tasks", icon: ListChecks, show: true },
            { href: "/schedule", label: "Schedule (visits and who is off)", icon: CalendarDays, show: true },
            { href: "/materials", label: "Material requests", icon: Package, show: true },
            { href: "/personal", label: "Personal notes & to-dos", icon: NotebookTabs, show: true },
            { href: "/products", label: "Products (for material requests)", icon: Boxes, show: can.createProjects(profile.role) },
            { href: "/clients", label: "Customers", icon: Building2, show: can.createProjects(profile.role) },
            { href: "/help", label: "Help & how-to guides", icon: CircleHelp, show: true },
          ]
            .filter((l) => l.show)
            .map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden">
                <Card className="hover:bg-accent/50">
                  <CardContent className="flex items-center gap-3 p-5">
                    <Icon className="size-5 text-primary" aria-hidden />
                    <span className="flex-1 font-medium">{label}</span>
                    <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
                  </CardContent>
                </Card>
              </Link>
            ))}

          {can.manageUsers(profile.role) && (
            <Link href="/admin" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden">
              <Card className="hover:bg-accent/50">
                <CardContent className="flex items-center gap-3 p-5">
                  <ShieldCheck className="size-5 text-primary" aria-hidden />
                  <span className="flex-1 font-medium">Admin: users &amp; settings</span>
                  <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
                </CardContent>
              </Card>
            </Link>
          )}
          <SignOutButton />
          <p className="text-center text-xs text-muted-foreground">
            App version {(process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev").slice(0, 7)}
          </p>
        </div>
      </div>
    </>
  );
}
