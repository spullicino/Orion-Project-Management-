"use client";

import { Inbox, Plus, Ticket, Wrench } from "lucide-react";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { SectionTabs } from "@/components/ui/section-tabs";
import { StatusBadge } from "@/components/ui/status-badge";
import { GENERAL_STATUSES, MATERIAL_STATUS, PROJECT_STATUS, TICKET_PRIORITY, TICKET_STATUS, TICKET_STATUSES } from "@/lib/status";

type View = "open" | "mine" | "unassigned" | "waiting" | "overdue" | "done" | "all";

export function Preview() {
  const [view, setView] = useState<View | null>("open");
  const [statuses, setStatuses] = useState<string[]>(["new", "in_progress"]);
  return (
    <main className="mx-auto grid max-w-3xl gap-6 p-4 md:p-8">
      <SectionTabs
        label="Preview sections"
        tabs={[
          { href: "/dev/ui-kit-preview", label: "Tickets", icon: Ticket, count: 7 },
          { href: "/dev/x-maintenance", label: "Maintenance", icon: Wrench, count: 0 },
          { href: "/dev/x-customers", label: "Customers & sites" },
          { href: "/dev/x-report", label: "Report" },
          { href: "/dev/x-settings", label: "Settings" },
        ]}
      />
      <Card>
        <CardContent className="grid gap-3 p-4">
          <h2 className="font-semibold">FilterChips — single</h2>
          <FilterChips<View>
            label="Ticket view"
            value={view}
            onChange={setView}
            options={[
              { value: "open", label: "Open", count: 12 },
              { value: "mine", label: "Mine", count: 3 },
              { value: "unassigned", label: "Unassigned", count: 0 },
              { value: "waiting", label: "Waiting", count: 2 },
              { value: "overdue", label: "Overdue", count: 1 },
              { value: "done", label: "Done", disabled: true },
              { value: "all", label: "All" },
            ]}
          />
          <h2 className="font-semibold">FilterChips — multiple</h2>
          <FilterChips
            multiple
            label="Ticket status"
            value={statuses}
            onChange={setStatuses}
            options={TICKET_STATUSES.map((s) => ({ value: s, label: TICKET_STATUS[s].label }))}
          />
          <p data-testid="picked" className="text-sm text-muted-foreground">Picked: {view ?? "none"} · {statuses.join(", ") || "none"}</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-3 p-4">
          <h2 className="font-semibold">StatusBadge</h2>
          <div className="flex flex-wrap gap-2">
            {TICKET_STATUSES.map((s) => <StatusBadge key={s} status={TICKET_STATUS[s]} />)}
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={TICKET_PRIORITY.urgent} />
            <StatusBadge status={MATERIAL_STATUS.partly_delivered} />
            {Object.values(PROJECT_STATUS).map((p) => <StatusBadge key={p.label} status={p} size="default" />)}
          </div>
          <div className="flex flex-wrap gap-2">
            {GENERAL_STATUSES.map((g) => <StatusBadge key={g.value} label={g.label} color={g.color} srPrefix="Status" />)}
          </div>
        </CardContent>
      </Card>
      <EmptyState
        icon={Inbox}
        title="No open tickets"
        description="New emails to support@ and tickets you create appear here."
        action={{ label: "New ticket", icon: Plus, href: "/dev/ui-kit-preview?new=1" }}
        secondaryAction={{ label: "Show all tickets", onClick: () => setView("all") }}
      />
      <Card>
        <CardContent className="p-4">
          <EmptyState size="sm" title="Nothing due this month." />
        </CardContent>
      </Card>
    </main>
  );
}
