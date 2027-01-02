"use client";

import { Clock, Handshake, Headset, Loader2, Search, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { setModuleAccess } from "@/app/(app)/admin/modules/actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ROLE_LABEL } from "@/lib/auth/roles";
import type { AppRole } from "@/types/database";

type Level = "agent" | "manager" | "viewer";
type Module = "aftersales" | "attendance" | "crm";
type Person = { id: string; name: string; role: AppRole };
type Access = { userId: string; module: Module; level: Level };

const MODULE_INFO: Record<Module, { title: string; icon: LucideIcon; description: string; levels: { value: "" | Level; label: string }[] }> = {
  aftersales: {
    title: "Aftersales",
    icon: Headset,
    description: "Support tickets from customers, their sites and warranty.",
    levels: [
      { value: "", label: "No access" },
      { value: "agent", label: "Agent — handles tickets" },
      { value: "manager", label: "Manager — also settings & deleting" },
    ],
  },
  attendance: {
    title: "Time & Attendance",
    icon: Clock,
    description: "Punch in and out from the phone, with where it was done.",
    levels: [
      { value: "", label: "No access" },
      { value: "agent", label: "Employee — punches in/out, sees own hours" },
      { value: "viewer", label: "HR — view & export only (everyone's hours)" },
      { value: "manager", label: "Manager — who's in, timesheets, corrections" },
    ],
  },
  crm: {
    title: "CRM",
    icon: Handshake,
    description: "Clients & sites, notes, follow-ups and data quality — separate from Aftersales. Managers always have it (as agents). Tender-only and external people never do.",
    levels: [
      { value: "", label: "No access" },
      { value: "viewer", label: "View only — reads clients and notes" },
      { value: "agent", label: "Agent — notes, follow-ups, client details" },
      { value: "manager", label: "Manager — also merges clients, data quality" },
    ],
  },
};

export function ModulesView({ people, access, crm = false }: { people: Person[]; access: Access[]; /** Database update 0076 is in. */ crm?: boolean }) {
  return (
    <div className="grid gap-6">
      {(Object.keys(MODULE_INFO) as Module[]).filter((m) => m !== "crm" || crm).map((m) => (
        <ModuleCard key={m} module={m} people={people} access={access} />
      ))}
    </div>
  );
}

function ModuleCard({ module, people, access }: { module: Module; people: Person[]; access: Access[] }) {
  const info = MODULE_INFO[module];
  const Icon = info.icon;
  const router = useRouter();
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const level = useMemo(() => new Map(access.filter((a) => a.module === module).map((a) => [a.userId, a.level])), [access, module]);
  const shown = people.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  // CRM: administrators and managers always have it (managers at least as agents).
  const always = (p: Person) => p.role === "admin" || (module === "crm" && p.role === "manager");
  const count = people.filter((p) => always(p) || level.has(p.id)).length;

  return (
    <Card id={module} className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-5 text-primary" aria-hidden /> {info.title}
        </CardTitle>
        <CardDescription>
          {info.description} {count} {count === 1 ? "person has" : "people have"} access. People without access don&apos;t see it at all.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person" aria-label={`Find a person (${info.title})`} className="pl-9" />
        </div>
        <ul className="grid max-h-[28rem] divide-y overflow-y-auto rounded-xl border">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.name}</span>
                <span className="block text-xs text-muted-foreground">{ROLE_LABEL[p.role]}</span>
              </span>
              {p.role === "admin" ? (
                <span className="text-sm text-muted-foreground">Always (administrator)</span>
              ) : (
                <span className="flex w-full items-center gap-2 sm:w-72">
                  {saving === p.id && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />}
                  <NativeSelect
                    aria-label={`${info.title} access for ${p.name}`}
                    value={level.get(p.id) ?? ""}
                    disabled={saving === p.id}
                    onChange={async (e) => {
                      setSaving(p.id);
                      const res = await setModuleAccess({ userId: p.id, module, level: (e.target.value || null) as Level | null });
                      setSaving(null);
                      if (!res.ok) return void toast.error(res.error);
                      toast.success(e.target.value ? `${p.name} can use ${info.title}` : `${p.name} no longer has ${info.title}`);
                      router.refresh();
                    }}
                  >
                    {info.levels
                      .filter((l) => !(module === "crm" && p.role === "manager" && (l.value === "viewer" || l.value === "agent")))
                      .map((l) => (
                        <option key={l.value} value={l.value}>
                          {module === "crm" && p.role === "manager" && l.value === "" ? "Agent (every manager)" : l.label}
                        </option>
                      ))}
                  </NativeSelect>
                </span>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
