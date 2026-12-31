"use client";

import { usePathname } from "next/navigation";
import { DetailSkeleton, TableSkeleton, TicketsSkeleton } from "@/components/ui/page-skeletons";
import { LoadingArea, Skeleton } from "@/components/ui/skeleton";

/** Aftersales: the shape of the page being opened (tickets list, a ticket, maintenance…). */
export default function Loading() {
  const path = usePathname();
  if (path === "/aftersales") return <TicketsSkeleton />;
  if (/^\/aftersales\/tickets\/[^/]+/.test(path)) return <DetailSkeleton label="Loading the ticket" />;
  if (/^\/aftersales\/maintenance\/[^/]+$/.test(path) && !path.endsWith("/report")) return <DetailSkeleton label="Loading the plan" />;
  if (path.startsWith("/aftersales/maintenance")) return <TableSkeleton label="Loading maintenance" kind="maintenance" cols={5} />;
  if (path.startsWith("/aftersales/visits")) return <TableSkeleton label="Loading visits" kind="visits" cols={4} />;
  if (path.startsWith("/aftersales/customers")) return <TableSkeleton label="Loading clients" kind="clients" cols={4} />;
  return (
    <LoadingArea>
      <Skeleton className="mb-4 h-8 w-48" />
      <Skeleton className="h-64" />
    </LoadingArea>
  );
}
