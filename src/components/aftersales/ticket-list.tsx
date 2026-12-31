"use client";

import { Globe, Mail, UserRound } from "lucide-react";
import Link from "next/link";
import { slaInfo, ticketRef } from "@/lib/aftersales";
import { todayISO } from "@/lib/board";
import type { TicketRow } from "@/types/aftersales";
import { PriorityPill, SlaPill, StatusPill } from "./pills";

export const when = (iso: string) => {
  const d = new Date(iso);
  // Same Malta day (not the server's or the browser's own day).
  const same = todayISO(d) === todayISO();
  return new Intl.DateTimeFormat("en-GB", same ? { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" } : { day: "numeric", month: "short", timeZone: "Europe/Malta" }).format(d);
};

export function TicketList({ tickets, empty, nowMs }: { tickets: TicketRow[]; empty: string; nowMs: number }) {
  if (!tickets.length) return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
      {tickets.map((t) => (
        <li key={t.id}>
          <Link href={`/aftersales/tickets/${t.number}`} className="grid gap-1 p-3 hover:bg-accent/50 md:px-4">
            <span className="flex min-w-0 items-start gap-2">
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-muted-foreground">
                  {ticketRef(t.number)}
                  {t.category && ` · ${t.category}`}
                </span>
                <span className="block break-words font-medium">{t.subject}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{when(t.updated_at)}</span>
            </span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <StatusPill status={t.status} />
              <PriorityPill priority={t.priority} hideNormal />
              <SlaPill info={slaInfo(t, nowMs)} />
              {t.source === "email" && <Mail className="size-4 text-muted-foreground" aria-label="From an email" />}
              {t.source === "portal" && <Globe className="size-4 text-muted-foreground" aria-label="From the portal" />}
              <span className="min-w-0 truncate text-muted-foreground">{[t.customer, t.site].filter(Boolean).join(" · ") || "No customer yet"}</span>
              <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
                <UserRound className="size-3.5" aria-hidden /> {t.assignee ?? "Not assigned"}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
