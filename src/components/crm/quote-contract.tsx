"use client";

import { Award, CheckCircle2, ClipboardList, Download, FileDiff, FolderKanban, Loader2, Plus, Receipt, Undo2, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { createVariation, setMilestone, winConvert, winConvertPickers } from "@/app/(app)/crm/quotes/contract-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { maltaWhen } from "@/lib/crm";
import { MILESTONE_STATUS, TRIGGER_LABEL, WON_REASONS, materialCandidates, toInvoice, type ContractMilestone, type QuoteContract } from "@/lib/quote-contract";
import { money, quoteRef } from "@/lib/quotes";
import { cn } from "@/lib/utils";

const dateLabel = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

type Opp = { id: string; number: number; title: string; stage: string; customer_id: string | null; site_id: string | null; project_id: string | null; ticket_id: string | null; prospect_name: string | null };
type Line = { id: string; kind: string; qty: number | null; unit: string | null; description: string; option: string };

// ------------------------------------------------------------------ Confirm win & convert
/**
 * From a quote the client accepted: mark the opportunity won (with a reason), keep the contract (the options
 * accepted, their total and the payment milestones), and make or link the client, site, project, ticket and
 * maintenance plan in one go — plus a draft material request from the accepted material lines.
 */
export function WinConvertButton({ quoteId, quoteNumber, opp, customerName, accepted, lines }: { quoteId: string; quoteNumber: number; opp: Opp; customerName: string | null; accepted: string[]; lines: Line[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className="h-11" onClick={() => setOpen(true)} data-win-convert>
        <Award className="size-4" aria-hidden /> Confirm win &amp; convert
      </Button>
      {open && <WinConvertDialog quoteId={quoteId} quoteNumber={quoteNumber} opp={opp} customerName={customerName} accepted={accepted} lines={lines} onClose={() => setOpen(false)} />}
    </>
  );
}

function WinConvertDialog({ quoteId, quoteNumber, opp, customerName, accepted, lines, onClose }: { quoteId: string; quoteNumber: number; opp: Opp; customerName: string | null; accepted: string[]; lines: Line[]; onClose: () => void }) {
  const router = useRouter();
  const candidates = materialCandidates(lines, accepted);
  const [pickers, setPickers] = useState<{ projects: { id: string; name: string; code: string | null }[]; manager: boolean } | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [site, setSite] = useState({ on: !opp.site_id, name: opp.title, address: "" });
  const [project, setProject] = useState<{ mode: "new" | "link" | "none"; name: string; code: string; start: string; link: string }>({ mode: opp.project_id ? "none" : "new", name: opp.title, code: "", start: "", link: "" });
  const [ticket, setTicket] = useState({ on: false, subject: `Install: ${opp.title}` });
  const [maint, setMaint] = useState({ on: false, title: `Maintenance: ${opp.title}`, every: "12", next: "" });
  const [mats, setMats] = useState<Set<string>>(() => new Set(candidates.map((l) => l.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; project_id: string | null; draft: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    void winConvertPickers(quoteId).then((r) => {
      if (!live) return;
      setPickers(r.ok && r.data ? r.data : { projects: [], manager: false });
      if (!(r.ok && r.data?.manager)) setProject((p) => (p.mode === "new" ? { ...p, mode: "none" } : p));
    });
    return () => {
      live = false;
    };
  }, [quoteId]);
  const hasProject = !!opp.project_id || project.mode === "new" || (project.mode === "link" && !!project.link);
  const box = "grid gap-2 rounded-xl border p-3";
  const check = (checked: boolean, onChange: (v: boolean) => void, label: string, disabled = false, hint?: string) => (
    <label className={cn("flex min-h-11 items-center gap-3 text-sm font-medium", disabled && "opacity-60")}>
      <input type="checkbox" className="size-5 accent-primary" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && (done ? (router.refresh(), onClose()) : onClose())}>
      <DialogContent
        title={done ? "Won and converted" : `Confirm win & convert ${quoteRef(quoteNumber)}`}
        description={done ? undefined : `The client accepted ${accepted.join(" + ")}. This marks OPP-${opp.number} won and keeps the contract — each thing is made once and linked, nothing is typed twice.`}
        className="max-w-xl"
      >
        {done ? (
          <div className="grid gap-3 text-sm" data-win-done>
            <p className="flex items-start gap-2 font-medium">
              <CheckCircle2 className="mt-0.5 size-4 text-emerald-600" aria-hidden /> {done.message}
            </p>
            <ul className="grid gap-1 pl-6">
              <li>
                <Link className="text-primary underline" href={`/crm/opportunities/${opp.id}`}>
                  OPP-{opp.number} — now Won
                </Link>
              </li>
              {done.project_id && (
                <li>
                  <Link className="text-primary underline" href={`/projects/${done.project_id}`}>
                    Open the project
                  </Link>
                  {done.draft && (
                    <>
                      {" "}
                      ·{" "}
                      <Link className="text-primary underline" href={`/projects/${done.project_id}/materials`}>
                        review the draft material request
                      </Link>
                    </>
                  )}
                </li>
              )}
            </ul>
            <div className="flex justify-end">
              <Button
                className="h-11"
                onClick={() => {
                  router.refresh();
                  onClose();
                }}
                data-win-close
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="grid gap-3"
            data-win-form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              setError(null);
              const res = await winConvert({
                quote_id: quoteId,
                reason,
                note,
                site: site.on && !opp.site_id ? { name: site.name, address: site.address } : null,
                project: !opp.project_id && project.mode === "new" ? { name: project.name, code: project.code, start_date: project.start } : null,
                link_project: !opp.project_id && project.mode === "link" ? project.link || null : null,
                ticket: ticket.on && !opp.ticket_id ? { subject: ticket.subject } : null,
                maintenance: maint.on ? { title: maint.title, every_months: maint.every ? Number(maint.every) : null, next_due: maint.next } : null,
                materials: hasProject ? [...mats] : [],
              });
              setBusy(false);
              if (!res.ok) return setError(res.error);
              toast.success(res.message ?? "Won");
              setDone({ message: res.message ?? "Won and converted", project_id: res.data?.project_id ?? null, draft: !!res.data?.draft_id });
            }}
          >
            <label className="grid gap-1 text-sm font-medium">
              Why did we win?
              <NativeSelect value={reason} onChange={(e) => setReason(e.target.value)} required data-win-reason>
                <option value="">Choose…</option>
                {WON_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Note (optional)
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Signed order received by email" />
            </label>

            <div className={box}>
              <p className="text-sm font-medium">Client</p>
              <p className="text-sm text-muted-foreground">{opp.customer_id ? (customerName ?? "Linked") : `Made from “${opp.prospect_name ?? opp.title}”`}</p>
            </div>
            <div className={box}>
              {check(site.on, (v) => setSite({ ...site, on: v }), opp.site_id ? "Site — already linked" : "Make a site", !!opp.site_id)}
              {site.on && !opp.site_id && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input aria-label="Site name" value={site.name} onChange={(e) => setSite({ ...site, name: e.target.value })} maxLength={160} />
                  <Input aria-label="Site address" placeholder="Address (optional)" value={site.address} onChange={(e) => setSite({ ...site, address: e.target.value })} maxLength={300} />
                </div>
              )}
            </div>
            <div className={box} data-win-project>
              <p className="text-sm font-medium">Project</p>
              {opp.project_id ? (
                <p className="text-sm text-muted-foreground">Already linked to a project.</p>
              ) : (
                <>
                  <div className="grid gap-1 sm:grid-cols-3" role="radiogroup" aria-label="Project">
                    {(
                      [
                        ["new", "Make a new one", !pickers?.manager],
                        ["link", "Link an existing one", false],
                        ["none", "No project", false],
                      ] as const
                    ).map(([k, label, off]) => (
                      <label key={k} className={cn("flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm", project.mode === k && "border-primary bg-primary/5", off && "opacity-50")}>
                        <input type="radio" name="project-mode" className="size-4 accent-primary" checked={project.mode === k} disabled={off} onChange={() => setProject({ ...project, mode: k })} />
                        {label}
                      </label>
                    ))}
                  </div>
                  {pickers && !pickers.manager && <p className="text-xs text-muted-foreground">Only managers make projects — link one, or leave it for a manager.</p>}
                  {project.mode === "new" && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input aria-label="Project name" value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} maxLength={160} className="sm:col-span-3" />
                      <Input aria-label="Project code" placeholder="Code (optional)" value={project.code} onChange={(e) => setProject({ ...project, code: e.target.value })} maxLength={40} />
                      <Input aria-label="Start date" type="date" value={project.start} onChange={(e) => setProject({ ...project, start: e.target.value })} className="sm:col-span-2" />
                    </div>
                  )}
                  {project.mode === "link" && (
                    <NativeSelect aria-label="Existing project" value={project.link} onChange={(e) => setProject({ ...project, link: e.target.value })} data-link-project>
                      <option value="">{pickers ? "Choose a project…" : "Loading…"}</option>
                      {pickers?.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code ? `${p.code} – ${p.name}` : p.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </>
              )}
            </div>
            <div className={box}>
              {check(ticket.on, (v) => setTicket({ ...ticket, on: v }), opp.ticket_id ? "Ticket — already linked" : "Make an Aftersales ticket", !!opp.ticket_id)}
              {ticket.on && !opp.ticket_id && <Input aria-label="Ticket subject" value={ticket.subject} onChange={(e) => setTicket({ ...ticket, subject: e.target.value })} maxLength={300} />}
            </div>
            <div className={box}>
              {check(maint.on, (v) => setMaint({ ...maint, on: v }), "Add a maintenance plan", false, "Maintenance managers")}
              {maint.on && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input aria-label="Plan title" value={maint.title} onChange={(e) => setMaint({ ...maint, title: e.target.value })} maxLength={200} className="sm:col-span-3" />
                  <NativeSelect aria-label="Repeats" value={maint.every} onChange={(e) => setMaint({ ...maint, every: e.target.value })}>
                    <option value="1">Every month</option>
                    <option value="3">Every 3 months</option>
                    <option value="6">Every 6 months</option>
                    <option value="12">Every year</option>
                    <option value="">Once</option>
                  </NativeSelect>
                  <Input aria-label="First visit" type="date" value={maint.next} onChange={(e) => setMaint({ ...maint, next: e.target.value })} className="sm:col-span-2" />
                </div>
              )}
            </div>
            {candidates.length > 0 && (
              <div className={box} data-win-materials>
                <p className="text-sm font-medium">Draft material request</p>
                <p className="text-xs text-muted-foreground">
                  {hasProject
                    ? "These lines go to the project as a draft — someone on the project reviews and sends it. Names and quantities only, no prices."
                    : "Make or link a project to put these in a draft request."}
                </p>
                <ul className="grid gap-1">
                  {candidates.map((l) => (
                    <li key={l.id}>
                      {check(
                        mats.has(l.id),
                        (v) =>
                          setMats((s) => {
                            const n = new Set(s);
                            if (v) n.add(l.id);
                            else n.delete(l.id);
                            return n;
                          }),
                        `${l.qty} ${l.unit ?? "pcs"} · ${l.description || "Item"}`,
                        !hasProject,
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {error && (
              <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" className="h-11 w-full sm:w-auto" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" className="h-11 w-full sm:w-auto" disabled={busy || !reason || (project.mode === "link" && !project.link && !opp.project_id)} data-win-submit>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Confirm win &amp; convert
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ The contract
export function ContractCard({ contract, isVariation }: { contract: QuoteContract; isVariation: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [invoicing, setInvoicing] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const c = contract;
  const left = toInvoice(c.milestones);
  const draft = c.drafts.find((d) => d.status === "draft");
  const change = async (m: ContractMilestone, status: ContractMilestone["status"], invoice?: string) => {
    setBusy(m.id);
    const res = await setMilestone({ id: m.id, status, invoice_ref: invoice ?? null });
    setBusy(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message ?? "Saved");
    setInvoicing(null);
    setRef("");
    router.refresh();
  };
  return (
    <section aria-label="Contract" className="mb-4 grid gap-3 rounded-2xl border border-emerald-300 bg-card p-4 text-sm" data-contract>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-base font-semibold">
            <Award className="size-5 text-emerald-600" aria-hidden /> {isVariation ? `Contract ${c.ref}` : "Won — contract"}
          </p>
          <p className="text-muted-foreground">
            {isVariation ? (
              <Link className="text-primary underline" href={`/crm/quotes/${c.quote_id}`}>
                {c.ref} · {c.title}
              </Link>
            ) : (
              <>
                Rev {c.rev}: {c.options.join(" + ")}
                {c.signer ? ` · accepted by ${c.signer}` : ""}
              </>
            )}
            {" · "}
            {c.created_by ? `confirmed by ${c.created_by}, ` : ""}
            {maltaWhen(c.created_at)}
          </p>
        </div>
        {c.rights.export && (
          <Button asChild variant="outline" className="h-11">
            <a href={`/api/quotes/milestones/${c.id}`} data-export-milestones>
              <Download className="size-4" aria-hidden /> Milestones CSV
            </a>
          </Button>
        )}
      </div>

      {c.money && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-contract-value>
          <div className="rounded-xl bg-muted/60 p-3">
            <dt className="text-xs text-muted-foreground">Accepted</dt>
            <dd className="font-semibold tabular-nums">{money(c.money.original.excl)}</dd>
          </div>
          <div className="rounded-xl bg-muted/60 p-3">
            <dt className="text-xs text-muted-foreground">Variations</dt>
            <dd className="font-semibold tabular-nums">{money(c.money.current.excl - c.money.original.excl)}</dd>
          </div>
          <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/30">
            <dt className="text-xs text-muted-foreground">Contract (excl. VAT)</dt>
            <dd className="font-semibold tabular-nums" data-contract-total>
              {money(c.money.current.excl)}
            </dd>
          </div>
          <div className="rounded-xl bg-muted/60 p-3">
            <dt className="text-xs text-muted-foreground">Incl. VAT</dt>
            <dd className="font-semibold tabular-nums">{money(c.money.current.incl)}</dd>
          </div>
        </dl>
      )}

      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        <li>
          <Link className="text-primary underline" href={`/crm/opportunities/${c.opportunity.id}`}>
            OPP-{c.opportunity.number}
          </Link>{" "}
          ({c.opportunity.stage === "won" ? "Won" : c.opportunity.stage})
        </li>
        {c.project && (
          <li className="flex items-center gap-1">
            <FolderKanban className="size-4" aria-hidden />
            {c.project.name ? (
              <Link className="text-primary underline" href={`/projects/${c.project.id}`}>
                {c.project.code ? `${c.project.code} – ${c.project.name}` : c.project.name}
              </Link>
            ) : (
              "A project (you can't open it)"
            )}
          </li>
        )}
        {c.maint_plan_id && (
          <li className="flex items-center gap-1">
            <Wrench className="size-4" aria-hidden /> Maintenance plan added
          </li>
        )}
        {draft && c.project && (
          <li className="flex items-center gap-1" data-contract-draft>
            <ClipboardList className="size-4" aria-hidden />
            <Link className="text-primary underline" href={`/projects/${draft.project_id}/materials`}>
              Draft material request ({draft.items} items) waiting
            </Link>
          </li>
        )}
      </ul>

      <div className="grid gap-2" data-milestones>
        <p className="flex items-center gap-2 font-medium">
          <Receipt className="size-4" aria-hidden /> Payment milestones
          {left && <span className="font-normal text-muted-foreground">· left to invoice {money(left.excl)} excl. VAT</span>}
        </p>
        <ul className="grid gap-2">
          {c.milestones.map((m) => (
            <li key={m.id} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_auto] sm:items-center" data-milestone={m.status}>
              <div className="min-w-0">
                <p className="font-medium">
                  {m.label} <span className="font-normal text-muted-foreground">· {Number(m.pct)}%</span>
                  {m.excl !== undefined && <span className="ml-1 tabular-nums">· {money(m.excl)} excl. ({money(m.incl)} incl.)</span>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {TRIGGER_LABEL[m.trigger]}
                  {m.due_date ? ` · ${dateLabel(m.due_date)}` : ""}
                  {m.status === "invoiced" && m.invoice_ref ? ` · invoice ${m.invoice_ref}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    m.status === "invoiced" ? "bg-emerald-100 text-emerald-800" : m.status === "ready" ? "bg-amber-100 text-amber-900" : m.due ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                  )}
                >
                  {m.status === "pending" && m.due ? "Due — mark ready" : MILESTONE_STATUS[m.status]}
                </span>
                {c.rights.manage && m.status === "pending" && (
                  <Button size="sm" variant="outline" className="h-11" disabled={busy === m.id} onClick={() => void change(m, "ready")} data-mark-ready>
                    Mark ready
                  </Button>
                )}
                {c.rights.manage && m.status !== "invoiced" && invoicing !== m.id && (
                  <Button size="sm" variant="outline" className="h-11" disabled={busy === m.id} onClick={() => setInvoicing(m.id)} data-mark-invoiced>
                    Invoiced…
                  </Button>
                )}
                {c.rights.manage && m.status !== "pending" && (
                  <Button size="sm" variant="ghost" className="h-11" disabled={busy === m.id} onClick={() => void change(m, m.status === "invoiced" ? "ready" : "pending")} aria-label={`Undo ${m.label}`}>
                    <Undo2 className="size-4" aria-hidden />
                  </Button>
                )}
              </div>
              {invoicing === m.id && (
                <form
                  className="flex flex-wrap items-center gap-2 sm:col-span-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void change(m, "invoiced", ref);
                  }}
                >
                  <Input aria-label="Invoice number" placeholder="Invoice no. from the accounts system" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} className="min-w-0 flex-1" autoFocus data-invoice-ref />
                  <Button type="submit" className="h-11" disabled={!ref.trim() || busy === m.id}>
                    {busy === m.id && <Loader2 className="size-4 animate-spin" aria-hidden />} Save
                  </Button>
                  <Button type="button" variant="ghost" className="h-11" onClick={() => setInvoicing(null)}>
                    Cancel
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Invoices are made in the accounts system — here you only mark what&apos;s ready and what was invoiced.</p>
      </div>

      <div className="grid gap-2" data-variations>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-medium">
            <FileDiff className="size-4" aria-hidden /> Variations
          </p>
          {c.rights.variation && <NewVariationButton quoteId={c.quote_id} />}
        </div>
        {c.variations.length === 0 ? (
          <p className="text-muted-foreground">None yet. Extra work or changes after the win go in a variation (VO-1, VO-2 …) — priced, approved and sent like a quote.</p>
        ) : (
          <ul className="grid gap-1">
            {c.variations.map((v) => (
              <li key={v.quote_id} className="flex flex-wrap items-center gap-2" data-variation={v.vo}>
                <Link className="font-medium text-primary underline" href={`/crm/quotes/${v.quote_id}`}>
                  {v.vo} · {v.ref}
                </Link>
                <span className="min-w-0 truncate text-muted-foreground">{v.title}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                  {v.answer === "accepted" ? "Accepted" : v.answer === "declined" ? "Declined" : v.answer === "changes_requested" ? "Changes requested" : v.status === "withdrawn" ? "Withdrawn" : v.sent ? "Sent" : "Draft"}
                </span>
                {v.excl !== undefined && <span className="tabular-nums">+{money(v.excl)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function NewVariationButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      className="h-11"
      disabled={busy}
      data-new-variation
      onClick={async () => {
        setBusy(true);
        const res = await createVariation({ quote_id: quoteId });
        if (!res.ok) {
          setBusy(false);
          return toast.error(res.error);
        }
        toast.success("Variation started");
        router.push(`/crm/quotes/${res.data!.id}`);
      }}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />} New variation
    </Button>
  );
}

/** On a variation: what it changes. */
export function VariationBanner({ no, of, ofRef, ofTitle }: { no: number; of: string; ofRef: string | null; ofTitle: string | null }) {
  return (
    <div className="mb-4 flex items-start gap-2 rounded-2xl border border-primary/30 bg-primary/5 p-4 text-sm" data-variation-banner>
      <FileDiff className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <p>
        <span className="font-semibold">Variation VO-{no}</span> to{" "}
        <Link className="text-primary underline" href={`/crm/quotes/${of}`}>
          {ofRef ?? "the original quote"}
          {ofTitle ? ` · ${ofTitle}` : ""}
        </Link>
        . Build, approve and send it like a quote; when the client accepts it, it&apos;s added to the contract and the opportunity&apos;s value.
      </p>
    </div>
  );
}
