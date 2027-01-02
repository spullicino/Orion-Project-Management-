"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { createGroups, type CreateAction } from "./nav-items";

/**
 * + Create in the computer's menu: the same actions as the phone's + Create
 * (plus Project and Customer), each opening the existing form. Not shown when
 * there's nothing this person can create.
 */
export function CreateMenu({ actions, collapsed }: { actions: CreateAction[]; collapsed: boolean }) {
  if (!actions.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Create"
        title={collapsed ? "Create" : undefined}
        className={cn(
          "flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
          collapsed ? "w-11" : "w-full px-3",
        )}
      >
        <Plus className="size-5" aria-hidden />
        {!collapsed && <span>Create</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={collapsed ? "right" : "bottom"} className="w-72">
        {createGroups(actions).map((g, n) => (
          <div key={g.key} role="group" aria-labelledby={`create-${g.key}`} data-create-group={g.key}>
            <p id={`create-${g.key}`} className={cn("px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground", n > 0 ? "pt-2" : "pt-1")}>
              {g.label}
            </p>
        {g.actions.map(({ key, label, description, href, icon: Icon }) => (
          <DropdownMenuItem key={key} asChild className="h-auto min-h-12 py-2">
            <Link href={href} data-create={key}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Icon aria-hidden />
              </span>
              <span className="grid min-w-0">
                <span className="font-medium">{label}</span>
                <span className="truncate text-xs text-muted-foreground">{description}</span>
              </span>
            </Link>
          </DropdownMenuItem>
        ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
