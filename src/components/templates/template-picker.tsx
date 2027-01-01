"use client";

import { ArrowLeft, Building2, CircleAlert, CloudOff, LayoutTemplate, Search, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSyncOptional } from "@/components/diary/outbox-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fetchTemplates } from "@/lib/templates/client";
import { KIND_LABEL, oneLine, summarize, type Known, type Summary, type TemplateKind, type TemplateRow } from "@/lib/templates/model";
import { cn } from "@/lib/utils";

/** What a template fills, what's left blank and what still needs choosing. */
export function TemplateSummary({ summary, compact = false }: { summary: Summary; compact?: boolean }) {
  return (
    <div className="grid gap-3 text-sm" data-template-summary>
      {summary.fills.length > 0 && (
        <div>
          <p className="font-medium">Fills in</p>
          <ul className="mt-1 grid gap-0.5 text-muted-foreground" data-template-fills>
            {summary.fills.map((f) => (
              <li key={f}>• {f}</li>
            ))}
          </ul>
        </div>
      )}
      {summary.blanked.length > 0 && (
        <ul className="grid gap-1 rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-template-blanked>
          {summary.blanked.map((b) => (
            <li key={b} className="flex gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {b}
            </li>
          ))}
        </ul>
      )}
      {summary.needs.length > 0 && (
        <div>
          <p className="font-medium">{compact ? "You still choose" : "You still choose (never copied)"}</p>
          <p className="mt-1 text-muted-foreground" data-template-needs>
            {summary.needs.join(" · ")}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * "Use template" in a create form (Prompt 21). Picks a template, shows exactly what it fills and what
 * still needs choosing, then only fills the form — nothing is created, posted or sent until the person
 * presses the form's own button. Works offline with the list saved on this device.
 */
export function UseTemplateButton({
  kind,
  known,
  onApply,
  className,
  today,
}: {
  kind: TemplateKind;
  /** People, categories… that can be chosen in this form (anything else is left blank, never named). */
  known?: Known;
  onApply: (t: TemplateRow, summary: Summary) => void;
  className?: string;
  today?: string;
}) {
  const sync = useSyncOptional();
  const userId = sync?.userId ?? null;
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<TemplateRow[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<TemplateRow | null>(null);

  const openPicker = async () => {
    setOpen(true);
    setPicked(null);
    setQ("");
    const res = await fetchTemplates(userId, kind);
    setList(res.list);
    setOffline(res.offline);
  };

  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    const all = list ?? [];
    return w ? all.filter((t) => `${t.name} ${t.note ?? ""} ${oneLine(kind, t.body)}`.toLowerCase().includes(w)) : all;
  }, [list, q, kind]);
  const groups: { key: string; label: string; icon: typeof Building2; items: TemplateRow[] }[] = [
    { key: "company", label: "Company templates", icon: Building2, items: shown.filter((t) => t.scope === "company") },
    { key: "personal", label: "My templates", icon: UserRound, items: shown.filter((t) => t.scope === "personal") },
  ];
  const summary = picked ? summarize(kind, picked.body, known, today) : null;

  return (
    <>
      <Button type="button" variant="outline" className={cn("h-11", className)} onClick={() => void openPicker()} data-use-template={kind}>
        <LayoutTemplate aria-hidden /> Use template
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={picked ? picked.name : `${KIND_LABEL[kind].one} templates`}
          description={picked ? "Check what it fills. Nothing is created until you press the form's own button." : "Fills the form for you to check — nothing is created or sent yet."}
          className="max-w-lg"
          data-template-picker
        >
          {!picked ? (
            <div className="grid gap-3">
              {offline && (
                <p className="flex items-center gap-2 rounded-lg bg-muted p-2 text-sm text-muted-foreground" data-template-offline>
                  <CloudOff className="size-4 shrink-0" aria-hidden /> No signal — showing the templates saved on this device.
                </p>
              )}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a template" aria-label="Find a template" className="pl-9" />
              </div>
              {list === null ? (
                <p className="p-3 text-sm text-muted-foreground">Loading templates…</p>
              ) : !shown.length ? (
                <p className="rounded-xl border p-4 text-sm text-muted-foreground" data-template-empty>
                  {list.length ? "No template matches." : `No ${KIND_LABEL[kind].one.toLowerCase()} templates yet.`} Make one in{" "}
                  <Link href="/templates" className="font-medium text-primary underline">
                    Templates
                  </Link>
                  {kind !== "project" && " or with “Save as template” on an existing one"}.
                </p>
              ) : (
                groups
                  .filter((g) => g.items.length)
                  .map((g) => (
                    <section key={g.key} className="grid gap-1.5" aria-label={g.label}>
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        <g.icon className="size-3.5" aria-hidden /> {g.label}
                      </h3>
                      <ul className="grid gap-1.5">
                        {g.items.map((t) => (
                          <li key={t.id}>
                            <button
                              type="button"
                              onClick={() => setPicked(t)}
                              className="grid min-h-11 w-full gap-0.5 rounded-xl border bg-card px-3 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                              data-template-option={t.name}
                            >
                              <span className="font-medium">{t.name}</span>
                              <span className="truncate text-sm text-muted-foreground">{t.note || oneLine(kind, t.body)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))
              )}
              <Link href="/templates" className="inline-flex min-h-11 items-center text-sm font-medium text-primary">
                Manage templates
              </Link>
            </div>
          ) : (
            <div className="grid gap-4">
              {summary && <TemplateSummary summary={summary} />}
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" className="h-11" onClick={() => setPicked(null)}>
                  <ArrowLeft aria-hidden /> Back
                </Button>
                <Button
                  type="button"
                  className="h-11"
                  data-apply-template
                  onClick={() => {
                    onApply(picked, summary!);
                    setOpen(false);
                  }}
                >
                  Fill the form
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Shown in the form once a template has filled it: what came from it and what's still to choose. */
export function AppliedTemplateNote({ name, summary, onClear }: { name: string; summary: Summary; onClear?: () => void }) {
  return (
    <div role="status" className="grid gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3" data-template-applied={name}>
      <div className="flex items-start gap-2">
        <LayoutTemplate className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p className="flex-1 text-sm">
          <span className="font-medium">Filled from “{name}”.</span> Check it — nothing is saved until you press the button below.
        </p>
        {onClear && (
          <Button type="button" variant="ghost" size="sm" className="h-11 shrink-0" onClick={onClear}>
            Clear
          </Button>
        )}
      </div>
      <TemplateSummary summary={summary} compact />
    </div>
  );
}

/**
 * Keeps this device's copy of the templates fresh (so they can be used with no signal later), and applies
 * a template named in the link (from the Templates library's "Use") once — it only fills the form.
 */
export function useTemplateLink(kind: TemplateKind, apply: (t: TemplateRow) => void) {
  const sync = useSyncOptional();
  const userId = sync?.userId ?? null;
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const wanted = new URLSearchParams(window.location.search).get("template");
    void fetchTemplates(userId, kind).then(({ list }) => {
      if (!alive || !wanted) return;
      const t = list.find((x) => x.id === wanted);
      // Drop it from the address so a reload doesn't fill the form again over what's been typed.
      const url = new URL(window.location.href);
      url.searchParams.delete("template");
      window.history.replaceState(window.history.state, "", url.toString());
      if (t) applyRef.current(t);
    });
    return () => {
      alive = false;
    };
  }, [userId, kind]);
}
