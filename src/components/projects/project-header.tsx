"use client";

import { Building2, CalendarDays, Link2, Plus, Settings, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { useBoard } from "@/components/board/board-context";
import { AvatarStack } from "@/components/board/cells";
import { ProjectSwitcher } from "@/components/board/project-switcher";
import { DetailHeader, OverflowMenu, PersonChip, type OverflowItem } from "@/components/detail/detail-shell";
import { HealthBadge } from "@/components/health-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { healthSummary, projectHealth } from "@/lib/health";
import { PROJECT_STATUS } from "@/lib/status";
import { extraCode, formatDate, fullName } from "@/lib/utils";

/**
 * The project's header (shared detail shell): code, name, status / health, client, dates, who runs it
 * and who's on it — and the next action (post today's update). The tabs below reach its tasks,
 * materials, photos, files and chat without leaving the project.
 */
export function ProjectHeader({ canPost }: { canPost: boolean }) {
  const { board, membersById, perms } = useBoard();
  const p = board.project;
  const managers = board.members.filter((m) => m.role === "manager" || m.role === "admin");
  const lead = managers[0];
  const post = canPost && !p.is_template && (
    <Button asChild data-primary-action>
      <Link href={`/daily-update?project=${p.id}`} title="Post today's daily update">
        <Plus aria-hidden /> Update
      </Link>
    </Button>
  );
  const overflow: OverflowItem[] = [
    { key: "settings", label: "Project settings", icon: Settings, href: `/projects/${p.id}/settings`, hidden: !perms.canManage },
    {
      key: "link",
      label: "Copy link",
      icon: Link2,
      onSelect: () => {
        void navigator.clipboard?.writeText(`${window.location.origin}/projects/${p.id}`).then(() => toast.success("Link copied"));
      },
    },
  ];
  const health = !p.is_template && p.status === "active" ? projectHealth(board.tasks.filter((t) => !t.is_internal), p.end_date) : null;
  return (
    <DetailHeader
      className="mb-4"
      compactMeta
      reference={
        <span className="inline-flex items-center gap-2">
          <span className="size-3 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
          {extraCode(p.name, p.code) ?? "Project"}
        </span>
      }
      title={
        <span className="inline-flex flex-wrap items-center gap-2 md:text-3xl">
          {p.name}
          {!p.is_template && <ProjectSwitcher currentId={p.id} />}
        </span>
      }
      status={
        <>
          {p.is_template && <Badge variant="secondary">Template</Badge>}
          {p.status !== "active" && <StatusBadge status={PROJECT_STATUS[p.status]} srPrefix="Project status" />}
          {health && (
            <Link href={`/projects/${p.id}/dashboard`} className="-my-2.5 inline-flex min-h-11 items-center rounded-full focus-visible:outline-none md:my-0 md:min-h-0 focus-visible:ring-2 focus-visible:ring-ring">
              <HealthBadge level={health.level} title={healthSummary(health)} />
            </Link>
          )}
        </>
      }
      meta={[
        { key: "client", icon: Building2, label: "Client", value: p.client?.name },
        { key: "dates", icon: CalendarDays, label: "Dates", value: p.start_date && p.end_date ? `${formatDate(p.start_date)} – ${formatDate(p.end_date)}` : p.end_date ? `Ends ${formatDate(p.end_date)}` : null },
        {
          key: "owner",
          icon: UserRound,
          label: "Managed by",
          value: lead ? (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <PersonChip name={fullName(lead)} src={lead.avatar_src} />
              {managers.length > 1 && <span className="shrink-0 text-muted-foreground">+{managers.length - 1}</span>}
            </span>
          ) : null,
        },
        {
          key: "crew",
          icon: Users,
          label: "On this project",
          value: board.members.length ? (
            <span className="inline-flex items-center gap-2" title={board.members.map(fullName).join(", ")}>
              <AvatarStack ids={board.members.map((m) => m.user_id)} members={membersById} max={5} size={24} />
              <span>
                {board.members.length} {board.members.length === 1 ? "person" : "people"}
              </span>
            </span>
          ) : null,
        },
      ]}
      actions={
        <>
          {post}
          <OverflowMenu items={overflow} />
        </>
      }
      mobileActions={post || undefined}
    />
  );
}
