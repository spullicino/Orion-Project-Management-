"use client";

import { CalendarDays, FileDiff, FileText, LayoutDashboard, Columns3, GanttChartSquare, Images, MessagesSquare, NotebookPen, Settings, Table2, Package } from "lucide-react";
import { SectionTabs, type SectionTab } from "@/components/ui/section-tabs";

/** A project's tabs, in order. Settings only for people who can manage the project. */
export function projectTabs(projectId: string, canManage: boolean): SectionTab[] {
  const at = (view: string) => `/projects/${projectId}/${view}`;
  return [
    { href: at("dashboard"), label: "Dashboard", icon: LayoutDashboard },
    { href: at("board"), label: "Board", icon: Table2 },
    { href: at("kanban"), label: "Kanban", icon: Columns3 },
    { href: at("gantt"), label: "Gantt", icon: GanttChartSquare },
    { href: at("calendar"), label: "Calendar", icon: CalendarDays },
    { href: at("diary"), label: "Daily updates", icon: NotebookPen },
    { href: at("photos"), label: "Photos", icon: Images },
    { href: at("files"), label: "Files", icon: FileText },
    { href: at("materials"), label: "Material requests", icon: Package },
    { href: at("variations"), label: "Variations", icon: FileDiff },
    { href: at("chat"), label: "Chat", icon: MessagesSquare },
    ...(canManage ? [{ href: at("settings"), label: "Settings", icon: Settings }] : []),
  ];
}

export function ProjectTabs({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  return <SectionTabs tabs={projectTabs(projectId, canManage)} label="Project views" />;
}
