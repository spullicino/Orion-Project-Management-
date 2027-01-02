"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveTender } from "@/app/(app)/tenders/actions";
import { Field } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { isoToMaltaLocal } from "@/lib/crm";
import { SOURCES, type Tender } from "@/lib/tenders";

type Category = { id: string; name: string; archived: boolean };

/**
 * Quick add (by hand) or change a tender's details. The published estimate is public information from the
 * notice — Orion's own bid price is in Pricing, for people with a pricing grant.
 */
export function TenderDialog({ tender, categories, onClose }: { tender: Tender | null; categories: Category[]; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    source: tender?.source ?? "epps",
    reference: tender?.reference ?? "",
    title: tender?.title ?? "",
    authority: tender?.authority ?? "",
    category_id: tender?.category_id ?? "",
    published_estimate: tender?.published_estimate != null ? String(tender.published_estimate) : "",
    published_on: tender?.published_on ?? "",
    clarification_deadline: isoToMaltaLocal(tender?.clarification_deadline),
    submission_deadline: isoToMaltaLocal(tender?.submission_deadline),
    url: tender?.url ?? "",
    fit_score: tender?.fit_score != null ? String(tender.fit_score) : "",
    fit_reason: tender?.fit_reason ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const errs = {
    reference: !f.reference.trim() ? "Write the tender's reference" : null,
    title: !f.title.trim() ? "Write what the tender is for" : null,
    url: f.url.trim() && !/^https?:\/\/\S+$/i.test(f.url.trim()) ? "Links start with http:// or https://" : null,
    fit_score: f.fit_score && !/^(100|\d{1,2})$/.test(f.fit_score) ? "A whole number, 0 to 100" : null,
  };
  const show = (k: keyof typeof errs) => (tried ? errs[k] : null);
  const dirty = !tender && (f.reference.trim() !== "" || f.title.trim() !== "");
  const cats = categories.filter((c) => !c.archived || c.id === tender?.category_id);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    setError(null);
    const res = await saveTender({ ...f, id: tender?.id });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? "Saved");
    onClose();
    if (!tender && res.data) router.push(`/tenders/${res.data.id}`);
    else router.refresh();
  }

  return (
    <FormSheet
      title={tender ? "Change tender details" : "Add a tender"}
      description={tender ? undefined : "Add a tender by hand. To bring in a list from e-PPS, use Import."}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={dirty}
      error={error}
      size="lg"
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} data-tender-save>
            {tender ? "Save" : "Add tender"}
          </SheetSubmit>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="td-ref" label="Reference" required error={show("reference")} hint="As on the notice, e.g. CT 2027/012">
          <Input value={f.reference} onChange={set("reference")} maxLength={120} autoComplete="off" data-tender-ref />
        </Field>
        <Field id="td-source" label="Where it's from">
          <NativeSelect value={f.source} onChange={set("source")}>
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="td-title" label="Title" required error={show("title")} className="md:col-span-2">
          <Input value={f.title} onChange={set("title")} maxLength={300} data-tender-title />
        </Field>
        <Field id="td-authority" label="Contracting authority" hint="Who published it (plain text)">
          <Input value={f.authority} onChange={set("authority")} maxLength={200} />
        </Field>
        <Field id="td-cat" label="Work category" hint="Routes it to the category's owner and team">
          <NativeSelect value={f.category_id} onChange={set("category_id")} data-tender-category>
            <option value="">None</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="td-est" label="Published estimate (€, excl. VAT)" hint="From the notice — not our price">
          <Input inputMode="decimal" value={f.published_estimate} onChange={set("published_estimate")} placeholder="e.g. 48500" />
        </Field>
        <Field id="td-pub" label="Published on">
          <Input type="date" value={f.published_on} onChange={set("published_on")} />
        </Field>
        <Field id="td-clar" label="Clarifications close" hint="Malta time">
          <Input type="datetime-local" value={f.clarification_deadline} onChange={set("clarification_deadline")} />
        </Field>
        <Field id="td-sub" label="Submission deadline" hint="Malta time">
          <Input type="datetime-local" value={f.submission_deadline} onChange={set("submission_deadline")} data-tender-deadline />
        </Field>
        <Field id="td-url" label="Link to the notice" error={show("url")} className="md:col-span-2">
          <Input type="url" inputMode="url" value={f.url} onChange={set("url")} placeholder="https://www.etenders.gov.mt/…" maxLength={1000} />
        </Field>
        <Field id="td-score" label="Fit score (0–100)" error={show("fit_score")}>
          <Input inputMode="numeric" value={f.fit_score} onChange={set("fit_score")} placeholder="e.g. 80" />
        </Field>
        <Field id="td-reason" label="Why it fits" className="md:col-span-2">
          <Textarea rows={2} value={f.fit_reason} onChange={set("fit_reason")} maxLength={1000} placeholder="e.g. CCTV and access control, like our Mater Dei job" />
        </Field>
      </div>
    </FormSheet>
  );
}
