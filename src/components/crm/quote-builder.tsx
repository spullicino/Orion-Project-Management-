"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  ChevronRight,
  ClipboardPaste,
  Copy,
  History,
  Loader2,
  Lock,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  StickyNote,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { newRevision, saveQuote, setQuoteStatus } from "@/app/(app)/crm/quotes/actions";
import { QuoteFiles } from "@/components/crm/quote-files";
import { QuoteAnswers } from "@/components/crm/quote-answers";
import { ContractCard, VariationBanner, WinConvertButton } from "@/components/crm/quote-contract";
import { QuoteWorkflow } from "@/components/crm/quote-workflow";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { maltaWhen } from "@/lib/crm";
import type { QuoteData, QuoteSending, TermsEntry } from "@/lib/data/quotes";
import { REVISION_STATUS_LABEL } from "@/lib/quote-send";
import { insertTerms, TERM_KIND_LABEL } from "@/lib/quote-terms";
import { oppRef } from "@/lib/opportunities";
import {
  LINE_KIND_LABEL,
  LINE_KINDS,
  MILESTONE_TRIGGER_LABEL,
  MILESTONE_TRIGGERS,
  OPTION_KIND_LABEL,
  OPTION_KINDS,
  PRICE_DISPLAY_LABEL,
  PRICE_DISPLAYS,
  QUOTE_STATUS_LABEL,
  blankLine,
  lineCost,
  lineSell,
  money,
  moveWithin,
  optionTotals,
  parseNumber,
  parsePastedRows,
  quoteRef,
  quoteWarnings,
  saveDoc,
  sectionSell,
  type LineKind,
  type OptionKind,
  type QuoteLine,
  type QuoteMilestone,
  type QuoteOption,
  type QuoteSection,
} from "@/lib/quotes";
import { cn } from "@/lib/utils";

type RevisionFields = {
  valid_until: string | null;
  price_display: QuoteData["revision"]["price_display"];
  intro: string | null;
  scope: string | null;
  terms: string | null;
  exclusions: string | null;
  assumptions: string | null;
  payment_terms: string | null;
  deposit_pct: number | null;
  default_vat_code: string;
};
type QuoteFields = { title: string; owner_id: string | null; site_id: string | null; contact_id: string | null };
type Doc = { quote: QuoteFields; revision: RevisionFields; options: QuoteOption[]; sections: QuoteSection[]; lines: QuoteLine[]; milestones: QuoteMilestone[] };
type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";
type Tab = "lines" | "terms" | "files" | "history";

const newId = () => crypto.randomUUID();
const dateLabel = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

/**
 * The quote builder. Computers: a spreadsheet grid (Enter moves down, paste rows from Excel, ↑/↓ to
 * reorder), options as tabs, sections, and the totals beside it. Phones: one card per line, tap to edit,
 * the total pinned at the bottom. Saves by itself a moment after each change; if someone else saved first,
 * it stops and asks to reload. Prices and costs appear only when the database returned them.
 */
export function QuoteBuilder({ data, nowMs, sending = null, library = [] }: { data: QuoteData; nowMs: number; sending?: QuoteSending | null; library?: TermsEntry[] }) {
  const router = useRouter();
  const { quote, revision, rights } = data;
  const canEdit = rights.edit;
  const may = { price: rights.pricing_edit, cost: rights.cost_edit };
  const [d, setD] = useState<Doc>(() => ({
    quote: { title: quote.title, owner_id: quote.owner_id, site_id: quote.site_id, contact_id: quote.contact_id },
    revision: {
      valid_until: revision.valid_until,
      price_display: revision.price_display,
      intro: revision.intro,
      scope: revision.scope,
      terms: revision.terms,
      exclusions: revision.exclusions,
      assumptions: revision.assumptions,
      payment_terms: revision.payment_terms,
      deposit_pct: revision.deposit_pct === null ? null : Number(revision.deposit_pct),
      default_vat_code: revision.default_vat_code,
    },
    options: data.options,
    sections: data.sections,
    lines: data.lines,
    milestones: data.milestones,
  }));
  const [save, setSave] = useState<SaveState>("saved");
  const [savedTick, setSavedTick] = useState(0);
  const [tab, setTab] = useState<Tab>("lines");
  const [optionId, setOptionId] = useState(() => data.options.find((o) => o.kind === "base")?.id ?? data.options[0]?.id ?? "");
  const [editLine, setEditLine] = useState<string | null>(null);
  const [revDialog, setRevDialog] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirm();

  const docRef = useRef(d);
  const versionRef = useRef(revision.version);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);
  const again = useRef(false);
  const blocked = useRef(false);
  useEffect(() => {
    docRef.current = d;
  }, [d]);

  // Leaving with changes not yet saved: ask first.
  useEffect(() => {
    if (save !== "dirty" && save !== "saving" && save !== "error") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function flush() {
    if (blocked.current) return;
    if (inflight.current) {
      again.current = true;
      return;
    }
    inflight.current = true;
    setSave("saving");
    const doc = saveDoc(
      {
        quote: docRef.current.quote as unknown as Record<string, unknown>,
        revision: docRef.current.revision as unknown as Record<string, unknown>,
        options: docRef.current.options.map((o) => ({ ...o, label: o.label.trim() || "Option" })),
        sections: docRef.current.sections,
        lines: docRef.current.lines,
        milestones: docRef.current.milestones.map((m) => ({ ...m, label: m.label.trim() || "Payment" })),
      },
      may,
    );
    if (!docRef.current.quote.title.trim()) delete (doc.quote as Record<string, unknown>).title;
    const r = await saveQuote({ revision_id: revision.id, version: versionRef.current, doc });
    inflight.current = false;
    if (!r.ok) {
      if (r.conflict) {
        blocked.current = true;
        setSave("conflict");
      } else {
        setSave("error");
        toast.error(r.error, { id: "quote-save" });
      }
      return;
    }
    versionRef.current = r.data!.version;
    if (again.current) {
      again.current = false;
      void flush();
    } else {
      setSave("saved");
      setSavedTick((t) => t + 1);
    }
  }

  /** Save anything pending and wait for it (before asking for approval). Returns the saved version. */
  async function saveNow(): Promise<number> {
    if (timer.current) clearTimeout(timer.current);
    if (save === "dirty") void flush();
    for (let i = 0; i < 100 && (inflight.current || again.current); i++) await new Promise((r) => setTimeout(r, 100));
    return versionRef.current;
  }

  const change = (fn: (x: Doc) => Doc) => {
    if (!canEdit || blocked.current) return;
    setD(fn);
    setSave("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  };

  // ------------------------------------------------------------------ Changing the parts
  const setLine = (id: string, patch: Partial<QuoteLine>) => change((x) => ({ ...x, lines: x.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const addLine = (sectionId: string, kind: LineKind = "material", after?: string) => {
    const l = blankLine(sectionId, newId(), kind);
    change((x) => {
      const i = after ? x.lines.findIndex((y) => y.id === after) : -1;
      if (i >= 0) return { ...x, lines: [...x.lines.slice(0, i + 1), l, ...x.lines.slice(i + 1)] };
      // At the end of the section.
      let last = -1;
      x.lines.forEach((y, j) => y.section_id === sectionId && (last = j));
      return { ...x, lines: last >= 0 ? [...x.lines.slice(0, last + 1), l, ...x.lines.slice(last + 1)] : [...x.lines, l] };
    });
    return l.id;
  };
  const removeLine = (id: string) => change((x) => ({ ...x, lines: x.lines.filter((l) => l.id !== id) }));
  const moveLine = (id: string, dir: -1 | 1) =>
    change((x) => {
      const l = x.lines.find((y) => y.id === id);
      return l ? { ...x, lines: moveWithin(x.lines, id, dir, (y) => y.section_id === l.section_id) } : x;
    });
  const duplicateLine = (id: string) =>
    change((x) => {
      const i = x.lines.findIndex((y) => y.id === id);
      return i < 0 ? x : { ...x, lines: [...x.lines.slice(0, i + 1), { ...x.lines[i], id: newId() }, ...x.lines.slice(i + 1)] };
    });
  const pasteRows = (line: QuoteLine, text: string) => {
    const rows = parsePastedRows(text);
    if (!rows.length) return false;
    change((x) => {
      const made: QuoteLine[] = rows.map((r) => {
        const l: QuoteLine = { ...blankLine(line.section_id, newId(), line.kind === "note" ? "material" : line.kind), description: r.description, qty: r.qty ?? 1, unit: r.unit ?? line.unit };
        if (may.price) Object.assign(l, { unit_sell: r.unit_sell, discount_pct: 0 });
        if (may.cost) Object.assign(l, { unit_cost: r.unit_cost, supplier: null });
        return l;
      });
      const i = x.lines.findIndex((y) => y.id === line.id);
      const replace = !line.description.trim() && (line.unit_sell ?? null) === null;
      return { ...x, lines: [...x.lines.slice(0, replace ? i : i + 1), ...made, ...x.lines.slice(i + 1)] };
    });
    toast.success(`${rows.length} line${rows.length === 1 ? "" : "s"} pasted`);
    return true;
  };

  const setSection = (id: string, patch: Partial<QuoteSection>) => change((x) => ({ ...x, sections: x.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const addSection = () => {
    const id = newId();
    change((x) => ({ ...x, sections: [...x.sections, { id, option_id: optionId, title: "New section", description: null, position: 0 }] }));
  };
  const removeSection = async (s: QuoteSection) => {
    const n = d.lines.filter((l) => l.section_id === s.id).length;
    if (n && !(await confirm(`Remove “${s.title}”?`, { body: `Its ${n} line${n === 1 ? "" : "s"} go too.`, confirmLabel: "Remove" }))) return;
    change((x) => ({ ...x, sections: x.sections.filter((y) => y.id !== s.id), lines: x.lines.filter((l) => l.section_id !== s.id) }));
  };
  const moveSection = (id: string, dir: -1 | 1) => change((x) => ({ ...x, sections: moveWithin(x.sections, id, dir, (y) => y.option_id === optionId) }));

  const addOption = () => {
    const o: QuoteOption = { id: newId(), label: `Option ${d.options.length + 1}`, kind: "alternative", position: d.options.length };
    const s: QuoteSection = { id: newId(), option_id: o.id, title: "Works", description: null, position: 0 };
    change((x) => ({ ...x, options: [...x.options, o], sections: [...x.sections, s] }));
    setOptionId(o.id);
  };
  const setOption = (id: string, patch: Partial<QuoteOption>) =>
    change((x) => ({
      ...x,
      options: x.options.map((o) => (o.id === id ? { ...o, ...patch } : patch.kind === "base" && o.kind === "base" ? { ...o, kind: "alternative" as OptionKind } : o)),
    }));
  const removeOption = async (o: QuoteOption) => {
    if (o.kind === "base") return void toast.error("Make another option the Base first");
    if (!(await confirm(`Remove option “${o.label}”?`, { body: "Its sections and lines go too.", confirmLabel: "Remove" }))) return;
    const secs = new Set(d.sections.filter((s) => s.option_id === o.id).map((s) => s.id));
    change((x) => ({ ...x, options: x.options.filter((y) => y.id !== o.id), sections: x.sections.filter((s) => !secs.has(s.id)), lines: x.lines.filter((l) => !secs.has(l.section_id)) }));
    setOptionId(d.options.find((y) => y.kind === "base")?.id ?? "");
  };

  // ------------------------------------------------------------------ Revision / status
  async function makeRevision(note: string) {
    setBusy("rev");
    if (timer.current) clearTimeout(timer.current);
    if (save === "dirty") await flush();
    const r = await newRevision({ quote_id: quote.id, note });
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    setRevDialog(false);
    toast.success(`Revision ${revision.rev} is locked — you're now editing the new revision`);
    router.replace(`/crm/quotes/${quote.id}`);
    router.refresh();
  }
  async function changeStatus(status: "draft" | "withdrawn") {
    if (status === "withdrawn" && !(await confirm(`Withdraw ${quoteRef(quote.number)}?`, { body: "It stays in the list under Withdrawn and can be reopened.", confirmLabel: "Withdraw" }))) return;
    setBusy("status");
    if (save === "dirty") await flush();
    const r = await setQuoteStatus({ quote_id: quote.id, status });
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(status === "withdrawn" ? "Quote withdrawn" : "Quote reopened");
    router.refresh();
  }

  // ------------------------------------------------------------------ What's shown
  const option = d.options.find((o) => o.id === optionId) ?? d.options[0];
  const sections = d.sections.filter((s) => s.option_id === option?.id);
  const totals = option ? optionTotals(option.id, d.sections, d.lines, d.revision.default_vat_code, data.vat) : null;
  const seePrice = rights.pricing_view;
  const seeCost = rights.cost_view;
  const warnings = totals ? quoteWarnings(totals, data.thresholds, { price: seePrice, cost: seeCost }) : [];
  const isCurrent = revision.id === quote.current_revision_id;
  const locked = !!revision.frozen_at;
  const expired = !!d.revision.valid_until && new Date(`${d.revision.valid_until}T23:59:59`).getTime() < nowMs;
  const names = Object.fromEntries(data.people.map((p) => [p.id, p.name]));
  const lineBeingEdited = d.lines.find((l) => l.id === editLine) ?? null;

  return (
    <>
      <PageHeader
        title={d.quote.title || "Untitled quote"}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-foreground">
              {quoteRef(quote.number)} · rev {revision.rev}
            </span>
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", quote.status === "withdrawn" ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary")}>
              {quote.status === "withdrawn" ? QUOTE_STATUS_LABEL.withdrawn : (REVISION_STATUS_LABEL[revision.status] ?? QUOTE_STATUS_LABEL[quote.status])}
            </span>
            {data.customerName && <span>{data.customerName}</span>}
            {data.opportunity && (
              <Link href={`/crm/opportunities/${data.opportunity.id}`} className="text-primary hover:underline">
                {oppRef(data.opportunity.number)}
              </Link>
            )}
            {data.tender && (
              <Link href={`/tenders/${data.tender.id}`} className="text-primary hover:underline">
                Tender {data.tender.reference}
              </Link>
            )}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <SaveBadge state={save} onRetry={() => void flush()} />}
            {rights.manage && quote.status !== "withdrawn" && isCurrent && sending?.answer !== "accepted" && (
              <Button variant="outline" className="h-11" onClick={() => setRevDialog(true)} disabled={!!busy || save === "conflict"} data-new-revision>
                <Copy className="size-4" aria-hidden /> New revision
              </Button>
            )}
            {rights.manage && quote.status !== "withdrawn" && (
              <Button variant="outline" className="h-11" onClick={() => changeStatus("withdrawn")} disabled={!!busy}>
                <Ban className="size-4" aria-hidden /> Withdraw
              </Button>
            )}
            {rights.manage && quote.status === "withdrawn" && (
              <Button className="h-11" onClick={() => changeStatus("draft")} disabled={!!busy}>
                <RotateCcw className="size-4" aria-hidden /> Reopen
              </Button>
            )}
          </div>
        }
      />

      {save === "conflict" && (
        <Banner tone="danger" icon={AlertTriangle}>
          Someone else changed this quote while you were editing — your last change wasn&apos;t saved.{" "}
          <Button size="sm" className="ml-1 h-9" onClick={() => window.location.reload()}>
            <RefreshCw className="size-4" aria-hidden /> Reload
          </Button>
        </Banner>
      )}
      {locked && !isCurrent && (
        <Banner tone="muted" icon={Lock}>
          Revision {revision.rev} is locked{revision.frozen_at ? ` (since ${maltaWhen(revision.frozen_at)})` : ""} and can&apos;t change.{" "}
          <Link href={`/crm/quotes/${quote.id}`} className="font-medium text-primary hover:underline">
            Open the current revision
          </Link>
        </Banner>
      )}
      {quote.status === "withdrawn" && (
        <Banner tone="muted" icon={Ban}>
          This quote is withdrawn. Reopen it to change it.
        </Banner>
      )}
      {revision.status === "draft" && quote.status !== "withdrawn" && !canEdit && (
        <Banner tone="muted" icon={Lock}>
          You can see this quote but not change it.
        </Banner>
      )}
      {!seePrice && (
        <Banner tone="muted" icon={Lock}>
          Prices are hidden — you don&apos;t have pricing access for this quote.
        </Banner>
      )}
      {canEdit && expired && (
        <Banner tone="warn" icon={AlertTriangle}>
          Valid until {dateLabel(d.revision.valid_until)} — that date has passed. Change it under Details &amp; terms.
        </Banner>
      )}

      {sending?.variation && <VariationBanner {...sending.variation} />}
      {data.opportunity && (
        <QuoteAnswers
          answers={sending?.answers ?? null}
          quoteId={quote.id}
          oppId={data.opportunity.id}
          won={!sending?.variation && !!sending?.contract}
          winSlot={
            sending?.contractsReady && !sending.variation && !sending.contract && sending.answer === "accepted" && rights.manage && quote.status === "sent" && data.opportunity.stage !== "lost" ? (
              <WinConvertButton
                quoteId={quote.id}
                quoteNumber={quote.number}
                opp={data.opportunity}
                customerName={data.customerName}
                accepted={(sending.answers?.find((x) => x.kind === "accepted")?.options ?? []).map((o) => o.label)}
                lines={data.lines.map((l) => ({
                  id: l.id,
                  kind: l.kind,
                  qty: l.qty,
                  unit: l.unit,
                  description: l.description,
                  option: data.options.find((o) => o.id === data.sections.find((x) => x.id === l.section_id)?.option_id)?.label ?? "",
                }))}
              />
            ) : undefined
          }
        />
      )}
      {sending?.contract && <ContractCard contract={sending.contract} isVariation={!!sending.variation} />}
      {quote.status !== "withdrawn" && (isCurrent || revision.status === "sent") && (
        <QuoteWorkflow
          quote={{ id: quote.id, number: quote.number, title: d.quote.title, status: quote.status }}
          revision={{ id: revision.id, rev: revision.rev, valid_until: d.revision.valid_until }}
          ref_={quoteRef(quote.number)}
          sending={sending}
          flush={saveNow}
          dirty={save === "dirty" || save === "saving"}
          nowMs={nowMs}
          savedTick={savedTick}
        />
      )}

      <div role="tablist" aria-label="Quote" className="mb-4 flex gap-1 overflow-x-auto border-b [scrollbar-width:none]">
        {(
          [
            ["lines", "Lines"],
            ["terms", "Details & terms"],
            ["files", sending?.files.length ? `Files (${sending.files.length})` : "Files"],
            ["history", "History"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            role="tab"
            type="button"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={cn("-mb-px h-11 shrink-0 border-b-2 px-4 text-sm font-medium", tab === v ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "lines" && option && (
        <div className="grid gap-5 pb-24 md:pb-20 2xl:grid-cols-[minmax(0,1fr)_300px] 2xl:pb-0">
          <div className="min-w-0 grid content-start gap-4">
            {/* Options: the Base, alternatives and optional add-ons. */}
            <div className="flex flex-wrap items-center gap-2" data-options>
              <div role="tablist" aria-label="Options" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
                {d.options.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    role="tab"
                    aria-selected={o.id === option.id}
                    onClick={() => setOptionId(o.id)}
                    className={cn("h-11 shrink-0 rounded-full border px-4 text-sm font-medium md:h-9", o.id === option.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
                  >
                    {o.label}
                    {o.kind !== "base" && <span className="ml-1 opacity-75">· {o.kind === "optional" ? "add-on" : "alt."}</span>}
                  </button>
                ))}
              </div>
              {canEdit && d.options.length < 20 && (
                <Button variant="outline" className="h-11 md:h-9" onClick={addOption}>
                  <Plus className="size-4" aria-hidden /> Option
                </Button>
              )}
            </div>
            {canEdit && (
              <div className="grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end" data-option-settings>
                <FormField id="opt-label" label="Option name">
                  <Input value={option.label} onChange={(e) => setOption(option.id, { label: e.target.value.slice(0, 120) })} className="h-11 text-base md:h-9 md:text-sm" />
                </FormField>
                <FormField id="opt-kind" label="Kind">
                  <NativeSelect value={option.kind} onChange={(e) => setOption(option.id, { kind: e.target.value as OptionKind })} className="h-11 text-base md:h-9 md:text-sm" disabled={option.kind === "base"}>
                    {OPTION_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {OPTION_KIND_LABEL[k]}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                {option.kind !== "base" && (
                  <Button variant="ghost" className="h-11 text-destructive md:h-9" onClick={() => removeOption(option)}>
                    <Trash2 className="size-4" aria-hidden /> Remove option
                  </Button>
                )}
              </div>
            )}

            {sections.map((s, si) => {
              const lines = d.lines.filter((l) => l.section_id === s.id);
              return (
                <Card key={s.id} data-section>
                  <CardHeader className="gap-2 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit ? (
                        <Input
                          value={s.title}
                          onChange={(e) => setSection(s.id, { title: e.target.value.slice(0, 200) })}
                          aria-label="Section title"
                          className="h-11 min-w-0 basis-full text-base font-semibold sm:basis-auto sm:flex-1 md:h-9 md:text-sm"
                        />
                      ) : (
                        <CardTitle className="min-w-0 flex-1 break-words text-base">{s.title}</CardTitle>
                      )}
                      {seePrice && <span className="mr-auto text-sm tabular-nums text-muted-foreground sm:mr-0">{money(sectionSell(s.id, d.lines))}</span>}
                      {canEdit && (
                        <span className="flex items-center">
                          <IconButton label="Move section up" onClick={() => moveSection(s.id, -1)} disabled={si === 0} icon={ArrowUp} />
                          <IconButton label="Move section down" onClick={() => moveSection(s.id, 1)} disabled={si === sections.length - 1} icon={ArrowDown} />
                          <IconButton label="Remove section" onClick={() => removeSection(s)} icon={Trash2} danger />
                        </span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-2">
                    <LinesGrid
                      lines={lines}
                      canEdit={canEdit}
                      may={may}
                      see={{ price: seePrice, cost: seeCost }}
                      vat={data.vat}
                      defaultVat={d.revision.default_vat_code}
                      setLine={setLine}
                      addLine={(after) => addLine(s.id, "material", after)}
                      removeLine={removeLine}
                      moveLine={moveLine}
                      openLine={setEditLine}
                      paste={pasteRows}
                    />
                    <LineCards lines={lines} see={{ price: seePrice, cost: seeCost }} openLine={setEditLine} />
                    {lines.length === 0 && <p className="py-2 text-sm text-muted-foreground">No lines yet.</p>}
                    {canEdit && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button variant="outline" className="h-11 md:h-9" onClick={() => setEditLine(addLine(s.id))} data-add-line>
                          <Plus className="size-4" aria-hidden /> Line
                        </Button>
                        <Button variant="ghost" className="h-11 md:h-9" onClick={() => addLine(s.id, "note")}>
                          <StickyNote className="size-4" aria-hidden /> Note
                        </Button>
                        <span className="hidden items-center gap-1 text-xs text-muted-foreground md:inline-flex">
                          <ClipboardPaste className="size-3.5" aria-hidden /> Paste rows from Excel into a description (Description, Qty, Unit{may.price ? ", Price" : ""}
                          {may.cost ? ", Cost" : ""}) · Alt+↑/↓ moves a line
                        </span>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
            {canEdit && sections.length < 100 && (
              <Button variant="outline" className="h-11 justify-self-start" onClick={addSection}>
                <Plus className="size-4" aria-hidden /> Section
              </Button>
            )}
          </div>

          {/* Totals: beside the lines on computers, below them on phones. */}
          {totals && (
            <aside className="grid content-start gap-3 md:grid-cols-2 2xl:sticky 2xl:top-4 2xl:grid-cols-1 2xl:self-start" data-totals>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">{option.label} — totals</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-1 text-sm">
                  {seePrice ? (
                    <>
                      <Row label="Excl. VAT" value={money(totals.sell_excl)} strong />
                      {totals.vat.map((v) => (
                        <Row key={v.code} label={vatLabel(v.code, data.vat)} value={money(v.vat)} hint={`on ${money(v.base)}`} />
                      ))}
                      <Row label="VAT" value={money(totals.vat_total)} />
                      <div className="my-1 border-t" />
                      <Row label="Incl. VAT" value={money(totals.sell_incl)} strong />
                    </>
                  ) : (
                    <p className="text-muted-foreground">{totals.lines} line{totals.lines === 1 ? "" : "s"} · prices hidden</p>
                  )}
                  {seeCost && (
                    <>
                      <div className="my-1 border-t" />
                      <Row label="Cost" value={money(totals.cost)} />
                      {seePrice && <Row label="Margin" value={totals.margin === null ? "—" : `${money(totals.margin)}${totals.margin_pct !== null ? ` · ${totals.margin_pct}%` : ""}`} />}
                    </>
                  )}
                  <p className="pt-1 text-xs text-muted-foreground">VAT rates and rounding are provisional until the accountant signs them off.</p>
                </CardContent>
              </Card>
              {warnings.length > 0 && (
                <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/30" data-warnings>
                  <CardContent className="grid gap-1 pt-4 text-sm">
                    {warnings.map((w) => (
                      <p key={w.key} className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden /> {w.text}
                      </p>
                    ))}
                    <p className="text-xs text-muted-foreground">Approval comes with sending (next step). Thresholds are provisional.</p>
                  </CardContent>
                </Card>
              )}
              {d.options.length > 1 && seePrice && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">All options</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-1 text-sm">
                    {d.options.map((o) => (
                      <Row key={o.id} label={`${o.label}${o.kind === "optional" ? " (add-on)" : ""}`} value={money(optionTotals(o.id, d.sections, d.lines, d.revision.default_vat_code, data.vat).sell_excl)} />
                    ))}
                    <p className="pt-1 text-xs text-muted-foreground">Excl. VAT. Add-ons are on top of the Base.</p>
                  </CardContent>
                </Card>
              )}
            </aside>
          )}

          {/* Computers narrower than the totals column: the totals pinned at the bottom. */}
          {seePrice && totals && (
            <div className="sticky bottom-4 z-30 hidden flex-wrap items-center justify-end gap-x-6 gap-y-1 rounded-xl border bg-card/95 px-4 py-2 text-sm shadow-lg backdrop-blur md:flex 2xl:hidden" data-total-bar-desk>
              <span className="mr-auto font-medium">{option.label}</span>
              <span>
                Excl. VAT <span className="font-semibold tabular-nums">{money(totals.sell_excl)}</span>
              </span>
              <span>
                VAT <span className="tabular-nums">{money(totals.vat_total)}</span>
              </span>
              <span>
                Incl. VAT <span className="font-semibold tabular-nums">{money(totals.sell_incl)}</span>
              </span>
              {seeCost && totals.margin_pct !== null && (
                <span>
                  Margin <span className="tabular-nums">{totals.margin_pct}%</span>
                </span>
              )}
            </div>
          )}
          {/* Phones: the total, pinned above the tab bar. */}
          {seePrice && totals && (
            <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 flex items-center justify-between gap-3 border-t bg-card/95 px-4 py-2 backdrop-blur md:hidden" data-total-bar>
              <span className="min-w-0 truncate text-sm text-muted-foreground">{option.label} · incl. VAT</span>
              <span className="font-semibold tabular-nums">{money(totals.sell_incl)}</span>
            </div>
          )}
        </div>
      )}

      {tab === "terms" && (
        <TermsTab
          d={d}
          canEdit={canEdit}
          change={change}
          vat={data.vat}
          people={data.people}
          sites={data.sites}
          contacts={data.contacts}
          seePrice={seePrice}
          total={totals?.sell_incl ?? null}
          library={library}
        />
      )}

      {tab === "files" && <QuoteFiles revisionId={revision.id} files={sending?.files ?? []} canEdit={canEdit} ready={!!sending} />}

      {tab === "history" && <HistoryTab data={data} names={names} />}

      <LineSheet
        line={lineBeingEdited}
        canEdit={canEdit}
        may={may}
        see={{ price: seePrice, cost: seeCost }}
        vat={data.vat}
        defaultVat={d.revision.default_vat_code}
        onChange={(patch) => lineBeingEdited && setLine(lineBeingEdited.id, patch)}
        onClose={() => setEditLine(null)}
        onRemove={() => {
          if (lineBeingEdited) removeLine(lineBeingEdited.id);
          setEditLine(null);
        }}
        onMove={(dir) => lineBeingEdited && moveLine(lineBeingEdited.id, dir)}
        onDuplicate={() => lineBeingEdited && duplicateLine(lineBeingEdited.id)}
      />

      <Dialog open={revDialog} onOpenChange={(o) => !busy && setRevDialog(o)}>
        {revDialog && <RevisionDialog rev={revision.rev} busy={busy === "rev"} onMake={makeRevision} onCancel={() => setRevDialog(false)} />}
      </Dialog>
      {confirmDialog}
    </>
  );
}

// ------------------------------------------------------------------ Pieces
function vatLabel(code: string, rates: QuoteData["vat"]) {
  const r = rates.find((x) => x.code === code);
  return r ? (r.kind === "standard" || r.kind === "reduced" ? `VAT ${r.rate}%` : r.label) : code;
}

function Row({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className={cn("min-w-0", strong ? "font-medium" : "text-muted-foreground")}>
        {label}
        {hint && <span className="ml-1 text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span className={cn("tabular-nums", strong && "font-semibold")}>{value}</span>
    </div>
  );
}

function Banner({ tone, icon: Icon, children }: { tone: "danger" | "muted" | "warn"; icon: typeof Lock; children: React.ReactNode }) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "mb-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm",
        tone === "danger" && "border-destructive/40 bg-destructive/5 text-destructive",
        tone === "warn" && "border-amber-300 bg-amber-50 dark:bg-amber-950/30",
        tone === "muted" && "bg-muted/50 text-muted-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </div>
  );
}

function SaveBadge({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "error")
    return (
      <Button variant="outline" className="h-11 text-destructive" onClick={onRetry} data-save-state="error">
        <AlertTriangle className="size-4" aria-hidden /> Not saved — retry
      </Button>
    );
  return (
    <span className="inline-flex h-11 items-center gap-1.5 px-2 text-sm text-muted-foreground" aria-live="polite" data-save-state={state}>
      {state === "saving" || state === "dirty" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : state === "saved" ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> : null}
      {state === "saving" || state === "dirty" ? "Saving…" : state === "saved" ? "Saved" : ""}
    </span>
  );
}

function IconButton({ label, icon: Icon, onClick, disabled, danger }: { label: string; icon: typeof Lock; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn("flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent disabled:opacity-30 md:size-9", danger && "hover:text-destructive")}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

/** A number cell: type freely ("12,5", "€ 250"); the total follows as soon as it reads as a number. */
function NumInput({ value, onValue, className, ...props }: Omit<React.ComponentProps<"input">, "value" | "onChange"> & { value: number | null | undefined; onValue: (v: number | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      {...props}
      inputMode="decimal"
      value={text ?? (value === null || value === undefined ? "" : String(value))}
      onFocus={(e) => {
        setText(value === null || value === undefined ? "" : String(value));
        props.onFocus?.(e);
      }}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim();
        if (v === "") onValue(null);
        else {
          const n = parseNumber(v);
          if (n !== null && n >= 0) onValue(n);
        }
      }}
      onBlur={(e) => {
        setText(null);
        props.onBlur?.(e);
      }}
      className={className}
    />
  );
}

const cell = "h-9 w-full rounded-md border border-transparent bg-transparent px-2 text-sm hover:border-input focus:border-ring focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-100";

/** Computers: the spreadsheet grid. */
function LinesGrid({
  lines,
  canEdit,
  may,
  see,
  vat,
  defaultVat,
  setLine,
  addLine,
  removeLine,
  moveLine,
  openLine,
  paste,
}: {
  lines: QuoteLine[];
  canEdit: boolean;
  may: { price: boolean; cost: boolean };
  see: { price: boolean; cost: boolean };
  vat: QuoteData["vat"];
  defaultVat: string;
  setLine: (id: string, p: Partial<QuoteLine>) => void;
  addLine: (after: string) => string;
  removeLine: (id: string) => void;
  moveLine: (id: string, dir: -1 | 1) => void;
  openLine: (id: string) => void;
  paste: (line: QuoteLine, text: string) => boolean;
}) {
  const tableRef = useRef<HTMLTableElement>(null);
  if (!lines.length) return null;
  const focus = (row: number, col: string) => {
    requestAnimationFrame(() => {
      const el = tableRef.current?.querySelector<HTMLElement>(`[data-cell="${col}"][data-row="${row}"]`);
      el?.focus();
      if (el instanceof HTMLInputElement) el.select();
    });
  };
  // Enter: the same column on the next line (a new line after the last); Shift+Enter: up.
  const onKey = (e: React.KeyboardEvent<HTMLElement>, row: number, col: string, line: QuoteLine) => {
    // Alt+↑ / Alt+↓: move the line (and keep editing it).
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && canEdit) {
      e.preventDefault();
      const dir = e.key === "ArrowUp" ? -1 : 1;
      if (row + dir < 0 || row + dir >= lines.length) return;
      moveLine(line.id, dir);
      return focus(row + dir, col);
    }
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (e.shiftKey) return focus(Math.max(0, row - 1), col);
    if (row === lines.length - 1) {
      if (!canEdit) return;
      addLine(line.id);
      return setTimeout(() => focus(row + 1, col === "kind" ? "description" : col), 30);
    }
    focus(row + 1, col);
  };
  const disabled = !canEdit;
  return (
    <div className="-mx-2 hidden overflow-x-auto md:block">
      <table ref={tableRef} className="w-full min-w-[760px] border-separate border-spacing-0 text-sm" data-lines-grid>
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="w-[92px] px-2 py-1 font-medium">Type</th>
            <th className="px-2 py-1 font-medium">Description</th>
            <th className="w-16 px-2 py-1 text-right font-medium">Qty</th>
            <th className="w-14 px-2 py-1 font-medium">Unit</th>
            {see.price && <th className="w-24 px-2 py-1 text-right font-medium">Unit price</th>}
            {see.price && <th className="w-14 px-2 py-1 text-right font-medium">Disc %</th>}
            <th className="w-[76px] px-2 py-1 font-medium">VAT</th>
            {see.price && <th className="w-[104px] px-2 py-1 text-right font-medium">Total</th>}
            {see.cost && <th className="w-24 px-2 py-1 text-right font-medium">Unit cost</th>}
            <th className="w-[76px] px-2 py-1" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const note = l.kind === "note";
            const sell = lineSell(l);
            return (
              <tr key={l.id} className={cn("align-top hover:bg-accent/30", note && "bg-muted/30")} data-line>
                <td className="border-t px-1 py-0.5">
                  <select value={l.kind} onChange={(e) => setLine(l.id, { kind: e.target.value as LineKind })} disabled={disabled} className={cell} data-cell="kind" data-row={i} onKeyDown={(e) => onKey(e, i, "kind", l)} aria-label="Type">
                    {LINE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {LINE_KIND_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="border-t px-1 py-0.5" colSpan={note ? 3 : 1}>
                  <textarea
                    rows={1}
                    value={l.description}
                    onChange={(e) => setLine(l.id, { description: e.target.value.replace(/\n/g, " ").slice(0, 2000) })}
                    onPaste={(e) => {
                      const t = e.clipboardData.getData("text/plain");
                      if (canEdit && (t.includes("\t") || t.trim().includes("\n")) && paste(l, t)) e.preventDefault();
                    }}
                    disabled={disabled}
                    placeholder={note ? "A note for the customer" : "What it is"}
                    className={cn(cell, "block h-auto min-h-9 resize-none py-1.5 leading-6 [field-sizing:content]", note && "italic")}
                    data-cell="description"
                    data-row={i}
                    onKeyDown={(e) => onKey(e, i, "description", l)}
                    aria-label="Description"
                  />
                </td>
                {!note && (
                  <>
                    <td className="border-t px-1 py-0.5">
                      <NumInput value={l.qty} onValue={(v) => setLine(l.id, { qty: v })} disabled={disabled} className={cn(cell, "text-right tabular-nums")} data-cell="qty" data-row={i} onKeyDown={(e) => onKey(e, i, "qty", l)} aria-label="Quantity" />
                    </td>
                    <td className="border-t px-1 py-0.5">
                      <input value={l.unit ?? ""} onChange={(e) => setLine(l.id, { unit: e.target.value.slice(0, 20) || null })} disabled={disabled} className={cell} data-cell="unit" data-row={i} onKeyDown={(e) => onKey(e, i, "unit", l)} aria-label="Unit" />
                    </td>
                  </>
                )}
                {see.price && (
                  <td className="border-t px-1 py-0.5">
                    {!note && (
                      <NumInput value={l.unit_sell} onValue={(v) => setLine(l.id, { unit_sell: v })} disabled={!may.price} className={cn(cell, "text-right tabular-nums")} data-cell="price" data-row={i} onKeyDown={(e) => onKey(e, i, "price", l)} aria-label="Unit price excl. VAT" />
                    )}
                  </td>
                )}
                {see.price && (
                  <td className="border-t px-1 py-0.5">
                    {!note && (
                      <NumInput
                        value={l.discount_pct ? l.discount_pct : null}
                        onValue={(v) => setLine(l.id, { discount_pct: v === null ? 0 : Math.min(100, v) })}
                        disabled={!may.price}
                        placeholder="0"
                        className={cn(cell, "text-right tabular-nums")}
                        data-cell="disc"
                        data-row={i}
                        onKeyDown={(e) => onKey(e, i, "disc", l)}
                        aria-label="Discount %"
                      />
                    )}
                  </td>
                )}
                <td className="border-t px-1 py-0.5">
                  {!note && (
                    <select value={l.vat_code ?? ""} onChange={(e) => setLine(l.id, { vat_code: e.target.value || null })} disabled={disabled} className={cell} data-cell="vat" data-row={i} onKeyDown={(e) => onKey(e, i, "vat", l)} aria-label="VAT">
                      <option value="">{vatShort(defaultVat, vat)} (default)</option>
                      {vat.map((v) => (
                        <option key={v.code} value={v.code}>
                          {vatShort(v.code, vat)}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                {see.price && <td className="border-t px-2 pb-0.5 pt-2 text-right tabular-nums">{note ? "" : money(sell)}</td>}
                {see.cost && (
                  <td className="border-t px-1 py-0.5">
                    {!note && (
                      <NumInput value={l.unit_cost} onValue={(v) => setLine(l.id, { unit_cost: v })} disabled={!may.cost} className={cn(cell, "text-right tabular-nums")} data-cell="cost" data-row={i} onKeyDown={(e) => onKey(e, i, "cost", l)} aria-label="Unit cost" />
                    )}
                  </td>
                )}
                <td className="border-t px-0 py-0.5">
                  <span className="flex justify-end">
                    <IconButton label="Line details" icon={MoreHorizontal} onClick={() => openLine(l.id)} />
                    {canEdit && <IconButton label="Remove line" icon={Trash2} onClick={() => removeLine(l.id)} danger />}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function vatShort(code: string, rates: QuoteData["vat"]) {
  const r = rates.find((x) => x.code === code);
  if (!r) return code;
  return r.kind === "standard" || r.kind === "reduced" ? `${r.rate}%` : r.kind === "zero" ? "0%" : r.kind === "exempt" ? "Exempt" : "Reverse";
}

/** Phones: one card per line; tap to edit. */
function LineCards({ lines, see, openLine }: { lines: QuoteLine[]; see: { price: boolean; cost: boolean }; openLine: (id: string) => void }) {
  if (!lines.length) return null;
  return (
    <ul className="grid gap-2 md:hidden" data-line-cards>
      {lines.map((l) => {
        const sell = lineSell(l);
        return (
          <li key={l.id}>
            <button type="button" onClick={() => openLine(l.id)} className="flex min-h-14 w-full items-start gap-2 rounded-lg border bg-background p-3 text-left active:bg-accent/50">
              <span className="min-w-0 flex-1">
                <span className={cn("block break-words", l.kind === "note" && "italic text-muted-foreground", !l.description && "text-muted-foreground")}>{l.description || "(no description)"}</span>
                {l.kind !== "note" && (
                  <span className="block text-sm text-muted-foreground">
                    {LINE_KIND_LABEL[l.kind]} · {l.qty ?? "—"} {l.unit ?? ""}
                    {see.price && l.unit_sell !== null && l.unit_sell !== undefined ? ` × ${money(l.unit_sell)}` : ""}
                    {see.price && l.discount_pct ? ` −${l.discount_pct}%` : ""}
                  </span>
                )}
              </span>
              {see.price && l.kind !== "note" && <span className="shrink-0 font-medium tabular-nums">{money(sell)}</span>}
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Every field of one line (phones: the way to edit; computers: supplier, "show on the quote"…). */
function LineSheet({
  line,
  canEdit,
  may,
  see,
  vat,
  defaultVat,
  onChange,
  onClose,
  onRemove,
  onMove,
  onDuplicate,
}: {
  line: QuoteLine | null;
  canEdit: boolean;
  may: { price: boolean; cost: boolean };
  see: { price: boolean; cost: boolean };
  vat: QuoteData["vat"];
  defaultVat: string;
  onChange: (p: Partial<QuoteLine>) => void;
  onClose: () => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
}) {
  const note = line?.kind === "note";
  const inp = "h-11 text-base md:text-sm";
  return (
    <Sheet open={!!line} onOpenChange={(o) => !o && onClose()}>
      <SheetContent title="Line" description="Edit one line of the quote">
        {line && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b px-4 pb-3 pt-4 md:pt-5">
              <h2 className="text-lg font-semibold">{canEdit ? "Edit line" : "Line"}</h2>
            </div>
            <div className="grid flex-1 content-start gap-4 overflow-y-auto p-4" data-line-sheet>
              <FormField id="ln-kind" label="Type">
                <NativeSelect value={line.kind} onChange={(e) => onChange({ kind: e.target.value as LineKind })} disabled={!canEdit} className={inp}>
                  {LINE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {LINE_KIND_LABEL[k]}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="ln-desc" label="Description">
                <Textarea value={line.description} onChange={(e) => onChange({ description: e.target.value.slice(0, 2000) })} disabled={!canEdit} rows={3} className="text-base md:text-sm" />
              </FormField>
              {!note && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <FormField id="ln-qty" label="Quantity">
                      <NumInput value={line.qty} onValue={(v) => onChange({ qty: v })} disabled={!canEdit} className={cn("flex w-full rounded-md border bg-background px-3", inp)} />
                    </FormField>
                    <FormField id="ln-unit" label="Unit">
                      <Input value={line.unit ?? ""} onChange={(e) => onChange({ unit: e.target.value.slice(0, 20) || null })} disabled={!canEdit} className={inp} placeholder="pcs, h, m, lot" />
                    </FormField>
                  </div>
                  {see.price && (
                    <div className="grid grid-cols-2 gap-3">
                      <FormField id="ln-price" label="Unit price excl. VAT (€)">
                        <NumInput value={line.unit_sell} onValue={(v) => onChange({ unit_sell: v })} disabled={!may.price} className={cn("flex w-full rounded-md border bg-background px-3", inp)} />
                      </FormField>
                      <FormField id="ln-disc" label="Discount %">
                        <NumInput value={line.discount_pct || null} onValue={(v) => onChange({ discount_pct: v === null ? 0 : Math.min(100, v) })} disabled={!may.price} placeholder="0" className={cn("flex w-full rounded-md border bg-background px-3", inp)} />
                      </FormField>
                    </div>
                  )}
                  <FormField id="ln-vat" label="VAT">
                    <NativeSelect value={line.vat_code ?? ""} onChange={(e) => onChange({ vat_code: e.target.value || null })} disabled={!canEdit} className={inp}>
                      <option value="">Quote default ({vatShort(defaultVat, vat)})</option>
                      {vat.map((v) => (
                        <option key={v.code} value={v.code}>
                          {v.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  {see.cost && (
                    <div className="grid gap-3 rounded-xl border border-dashed p-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Internal — never shown to the customer</p>
                      <div className="grid grid-cols-2 gap-3">
                        <FormField id="ln-cost" label="Unit cost (€)">
                          <NumInput value={line.unit_cost} onValue={(v) => onChange({ unit_cost: v })} disabled={!may.cost} className={cn("flex w-full rounded-md border bg-background px-3", inp)} />
                        </FormField>
                        <FormField id="ln-sup" label="Supplier">
                          <Input value={line.supplier ?? ""} onChange={(e) => onChange({ supplier: e.target.value.slice(0, 160) || null })} disabled={!may.cost} className={inp} />
                        </FormField>
                      </div>
                      {see.price && lineCost(line) !== null && <p className="text-sm text-muted-foreground">Line cost {money(lineCost(line))} · sells at {money(lineSell(line))}</p>}
                    </div>
                  )}
                  {see.price && <p className="text-sm">Line total excl. VAT: <span className="font-semibold tabular-nums">{money(lineSell(line))}</span></p>}
                </>
              )}
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" checked={line.show_in_pdf} onChange={(e) => onChange({ show_in_pdf: e.target.checked })} disabled={!canEdit} className="size-5" />
                <span className="text-sm">Show this line on the customer&apos;s quote (off: counted in the total, not listed)</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-2 border-t p-3">
              {canEdit && (
                <>
                  <IconButton label="Move up" icon={ArrowUp} onClick={() => onMove(-1)} />
                  <IconButton label="Move down" icon={ArrowDown} onClick={() => onMove(1)} />
                  <IconButton label="Duplicate" icon={Copy} onClick={onDuplicate} />
                  <Button variant="ghost" className="h-11 text-destructive" onClick={onRemove}>
                    <Trash2 className="size-4" aria-hidden /> Remove
                  </Button>
                </>
              )}
              <Button className="ml-auto h-11" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function TermsTab({
  d,
  canEdit,
  change,
  vat,
  people,
  sites,
  contacts,
  seePrice,
  total,
  library,
}: {
  library: TermsEntry[];
  d: Doc;
  canEdit: boolean;
  change: (fn: (x: Doc) => Doc) => void;
  vat: QuoteData["vat"];
  people: QuoteData["people"];
  sites: QuoteData["sites"];
  contacts: QuoteData["contacts"];
  seePrice: boolean;
  total: number | null;
}) {
  const setQ = (p: Partial<QuoteFields>) => change((x) => ({ ...x, quote: { ...x.quote, ...p } }));
  const setR = (p: Partial<RevisionFields>) => change((x) => ({ ...x, revision: { ...x.revision, ...p } }));
  const setM = (id: string, p: Partial<QuoteMilestone>) => change((x) => ({ ...x, milestones: x.milestones.map((m) => (m.id === id ? { ...m, ...p } : m)) }));
  const sum = Math.round(d.milestones.reduce((t, m) => t + (m.pct || 0), 0) * 100) / 100;
  const inp = "h-11 text-base md:text-sm";
  const text = (key: "intro" | "scope" | "exclusions" | "assumptions" | "terms" | "payment_terms", label: string, rows: number, max: number, hint?: string) => (
    <div className="grid gap-2">
      <FormField id={`t-${key}`} label={label} hint={hint}>
        <Textarea value={d.revision[key] ?? ""} onChange={(e) => setR({ [key]: e.target.value.slice(0, max) || null })} disabled={!canEdit} rows={rows} className="text-base md:text-sm" />
      </FormField>
      {canEdit && library.some((t) => t.kind === key) && (
        <NativeSelect
          aria-label={`Insert ${TERM_KIND_LABEL[key].toLowerCase()} from the library`}
          value=""
          onChange={(e) => {
            const t = library.find((x) => x.id === e.target.value);
            if (t) setR({ [key]: insertTerms(d.revision[key], t.body).slice(0, max) });
          }}
          className="h-11 text-base md:text-sm"
          data-library={key}
        >
          <option value="">Insert from library…</option>
          {library
            .filter((t) => t.kind === key)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
        </NativeSelect>
      )}
    </div>
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2" data-terms>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <FormField id="t-title" label="Title">
            <Input value={d.quote.title} onChange={(e) => setQ({ title: e.target.value.slice(0, 200) })} disabled={!canEdit} className={inp} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="t-owner" label="Owner">
              <NativeSelect value={d.quote.owner_id ?? ""} onChange={(e) => setQ({ owner_id: e.target.value || null })} disabled={!canEdit} className={inp}>
                <option value="">—</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="t-valid" label="Valid until">
              <Input type="date" value={d.revision.valid_until ?? ""} onChange={(e) => setR({ valid_until: e.target.value || null })} disabled={!canEdit} className={inp} />
            </FormField>
            <FormField id="t-site" label="Site">
              <NativeSelect value={d.quote.site_id ?? ""} onChange={(e) => setQ({ site_id: e.target.value || null })} disabled={!canEdit} className={inp}>
                <option value="">—</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="t-contact" label="Contact">
              <NativeSelect value={d.quote.contact_id ?? ""} onChange={(e) => setQ({ contact_id: e.target.value || null })} disabled={!canEdit} className={inp}>
                <option value="">—</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="t-display" label="Prices on the quote">
              <NativeSelect value={d.revision.price_display} onChange={(e) => setR({ price_display: e.target.value as RevisionFields["price_display"] })} disabled={!canEdit} className={inp}>
                {PRICE_DISPLAYS.map((p) => (
                  <option key={p} value={p}>
                    {PRICE_DISPLAY_LABEL[p]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="t-vat" label="Default VAT">
              <NativeSelect value={d.revision.default_vat_code} onChange={(e) => setR({ default_vat_code: e.target.value })} disabled={!canEdit} className={inp}>
                {vat.map((v) => (
                  <option key={v.code} value={v.code}>
                    {v.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          {text("intro", "Introduction", 3, 4000, "The opening words of the quote.")}
          {text("scope", "Scope of works", 5, 8000)}
        </CardContent>
      </Card>

      <div className="grid content-start gap-5">
        <Card data-milestones>
          <CardHeader>
            <CardTitle className="text-base">Payment</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <FormField id="t-deposit" label="Deposit %">
              <NumInput value={d.revision.deposit_pct} onValue={(v) => setR({ deposit_pct: v === null ? null : Math.min(100, v) })} disabled={!canEdit} className={cn("flex w-32 rounded-md border bg-background px-3", inp)} />
            </FormField>
            <div className="grid gap-2">
              <p className="text-sm font-medium">Payment milestones</p>
              {d.milestones.length === 0 && <p className="text-sm text-muted-foreground">None — add them if payment is in stages.</p>}
              {d.milestones.map((m, i) => (
                <div key={m.id} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[minmax(0,1fr)_80px_150px_auto] sm:items-center" data-milestone>
                  <Input value={m.label} onChange={(e) => setM(m.id, { label: e.target.value.slice(0, 160) })} disabled={!canEdit} placeholder="e.g. On delivery of materials" aria-label="Milestone" className={inp} />
                  <div className="flex items-center gap-1">
                    <NumInput value={m.pct} onValue={(v) => setM(m.id, { pct: v === null ? 0 : Math.min(100, v) })} disabled={!canEdit} aria-label="Percent" className={cn("flex w-full rounded-md border bg-background px-3 text-right", inp)} />
                    <span className="text-sm text-muted-foreground">%</span>
                  </div>
                  <NativeSelect value={m.trigger} onChange={(e) => setM(m.id, { trigger: e.target.value as QuoteMilestone["trigger"] })} disabled={!canEdit} aria-label="When" className={inp}>
                    {MILESTONE_TRIGGERS.map((t) => (
                      <option key={t} value={t}>
                        {MILESTONE_TRIGGER_LABEL[t]}
                      </option>
                    ))}
                  </NativeSelect>
                  <div className="flex items-center gap-1">
                    {m.trigger === "on_date" && <Input type="date" value={m.due_date ?? ""} onChange={(e) => setM(m.id, { due_date: e.target.value || null })} disabled={!canEdit} aria-label="Date" className={inp} />}
                    {seePrice && total !== null && <span className="whitespace-nowrap px-1 text-sm tabular-nums text-muted-foreground">{money(Math.round(total * m.pct) / 100)}</span>}
                    {canEdit && <IconButton label="Remove milestone" icon={Trash2} danger onClick={() => change((x) => ({ ...x, milestones: x.milestones.filter((y) => y.id !== m.id) }))} />}
                    {canEdit && i > 0 && <IconButton label="Move up" icon={ArrowUp} onClick={() => change((x) => ({ ...x, milestones: moveWithin(x.milestones, m.id, -1) }))} />}
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {canEdit && d.milestones.length < 20 && (
                  <Button
                    variant="outline"
                    className="h-11 md:h-9"
                    onClick={() => change((x) => ({ ...x, milestones: [...x.milestones, { id: newId(), position: x.milestones.length, label: "", pct: Math.max(0, Math.min(100, 100 - sum)) || 10, trigger: "manual", due_date: null }] }))}
                  >
                    <Plus className="size-4" aria-hidden /> Milestone
                  </Button>
                )}
                {d.milestones.length > 0 && (
                  <span className={cn("text-sm", sum === 100 ? "text-emerald-700" : sum > 100 ? "text-destructive" : "text-muted-foreground")}>
                    {sum}% of the total{sum !== 100 ? (sum > 100 ? " — more than 100%" : " — not yet 100%") : ""}
                  </span>
                )}
              </div>
            </div>
            {text("payment_terms", "Payment terms", 3, 4000)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Terms</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {text("exclusions", "Exclusions", 4, 8000, "What the price doesn't include.")}
            {text("assumptions", "Assumptions", 4, 8000)}
            {text("terms", "Terms and conditions", 6, 12000)}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function eventText(e: QuoteData["events"][number]) {
  const d = e.detail as Record<string, string | undefined>;
  switch (e.kind) {
    case "created":
      return `Started the quote${d.opportunity ? ` for ${d.opportunity}` : ""}`;
    case "revision":
      return `Made revision ${d.to ?? ""} — revision ${d.from ?? ""} is locked`;
    case "edited":
      return `Edited revision ${d.rev ?? ""}`;
    case "withdrawn":
      return "Withdrew the quote";
    case "reopened":
      return "Reopened the quote";
    case "owner":
      return `Made ${d.to ?? "someone"} the owner`;
    case "approval_requested":
      return "Asked for approval";
    case "approved":
      return "Approved it";
    case "rejected":
      return "Rejected it";
    case "changes_requested":
      return "Asked for changes";
    case "approval_cancelled":
      return "Cancelled the approval";
    case "back_to_draft":
      return "Put it back to draft";
    case "sent":
      return `Sent revision ${d.rev ?? ""}${d.to ? ` to ${d.to}` : ""}${d.channel && d.channel !== "email" ? ` (${d.channel === "whatsapp" ? "WhatsApp" : d.channel === "link" ? "link" : "download"})` : ""}`;
    case "shared":
      return `Shared revision ${d.rev ?? ""} again${d.to ? ` with ${d.to}` : ""}`;
    case "viewed":
      return "The client opened the link";
    case "client_accepted":
      return `Accepted${d.name ? ` by ${d.name}` : ""}${Array.isArray(d.options) && d.options.length ? `: ${(d.options as string[]).join(" + ")}` : ""} (confirmed with a code to ${d.email ?? "their email"})`;
    case "client_declined":
      return `Declined${d.name ? ` by ${d.name}` : ""}${e.note ? ` — “${e.note}”` : ""}`;
    case "client_changes":
      return `Asked for changes${d.name ? ` (${d.name})` : ""}${e.note ? ` — “${e.note}”` : ""}`;
    case "link_revoked":
      return "Turned off the client's link";
    case "reminded":
      return `Reminded the client${d.channel ? ` (${d.channel})` : ""}`;
    case "exported":
      return d.sent ? "Downloaded the PDF as sent" : "Previewed the PDF";
    case "downloaded":
      return d.by === "client" ? `The client downloaded ${d.file ?? "a file"}` : `Downloaded ${d.file ?? "a file"}`;
    case "file_added":
      return `Added ${d.file ?? "a file"}`;
    case "file_changed":
      return `Changed ${d.file ?? "a file"}`;
    case "file_removed":
      return `Removed ${d.file ?? "a file"}`;
    default:
      return e.kind;
  }
}

function HistoryTab({ data, names }: { data: QuoteData; names: Record<string, string> }) {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]" data-history>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4" aria-hidden /> History
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.events.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ol className="grid gap-3">
              {data.events.map((e) => (
                <li key={e.id} className="text-sm">
                  <p>
                    <span className="font-medium">{e.created_by ? names[e.created_by] || "Someone" : e.kind === "viewed" || e.kind === "downloaded" || e.kind.startsWith("client_") ? "Client" : "Someone"}</span> · {eventText(e)}
                  </p>
                  {e.note && <p className="text-muted-foreground">“{e.note}”</p>}
                  <p className="text-xs text-muted-foreground">{maltaWhen(e.created_at)}</p>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-4 text-xs text-muted-foreground">Edits are noted at most once every 10 minutes. Amounts are never written in the history.</p>
        </CardContent>
      </Card>
      <Card data-revisions>
        <CardHeader>
          <CardTitle className="text-base">Revisions</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-1">
            {data.revisions.map((r) => (
              <li key={r.id}>
                <Link
                  href={r.id === data.quote.current_revision_id ? `/crm/quotes/${data.quote.id}` : `/crm/quotes/${data.quote.id}?rev=${r.id}`}
                  className={cn("flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm hover:bg-accent", r.id === data.revision.id && "bg-accent")}
                >
                  <span className="font-medium">Rev {r.rev}</span>
                  <span className="text-muted-foreground">{r.frozen_at ? `locked ${maltaWhen(r.frozen_at)}` : "draft — being edited"}</span>
                  {r.frozen_at && <Lock className="ml-auto size-3.5 text-muted-foreground" aria-hidden />}
                </Link>
                {r.note && <p className="px-2 pb-1 text-xs text-muted-foreground">“{r.note}”</p>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

function RevisionDialog({ rev, busy, onMake, onCancel }: { rev: string; busy: boolean; onMake: (note: string) => void; onCancel: () => void }) {
  const [note, setNote] = useState("");
  return (
    <DialogContent title="Make a new revision?" description={`Revision ${rev} is locked for good — it can still be opened, never changed. Everything is copied into the new revision, which you then edit.`}>
      <FormField id="rev-note" label="Why (optional)" hint="e.g. Customer asked for fewer cameras">
        <Input value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} className="h-11 text-base md:text-sm" />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button variant="outline" className="h-11" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button className="h-11" onClick={() => onMake(note)} disabled={busy} data-confirm-revision>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden /> } Lock {rev} and copy
        </Button>
      </div>
    </DialogContent>
  );
}
