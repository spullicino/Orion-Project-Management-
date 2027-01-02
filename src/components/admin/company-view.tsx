"use client";

import { AlertTriangle, CheckCircle2, ImageUp, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { logoUploadTicket, saveCompanySettings, setCompanyLogo } from "@/app/(app)/admin/company/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { CompanySettings } from "@/lib/data/quotes";
import { placeholder } from "@/lib/quote-send";
import { createClient } from "@/lib/supabase/client";

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));

type Field = { key: keyof CompanySettings; label: string; hint?: string; long?: boolean; type?: string; inputMode?: "email" | "tel" | "url" };
const COMPANY: Field[] = [
  { key: "registered_name", label: "Registered company name", hint: "Exactly as registered with the Malta Business Registry" },
  { key: "trading_name", label: "Trading name (if different)" },
  { key: "company_number", label: "Company registration number", hint: "e.g. C 12345" },
  { key: "vat_number", label: "VAT number", hint: "e.g. MT12345678" },
  { key: "address", label: "Registered address", long: true },
  { key: "phone", label: "Phone", inputMode: "tel" },
  { key: "email", label: "Email for quotes", type: "email", inputMode: "email" },
  { key: "website", label: "Website", inputMode: "url" },
];
const BANK: Field[] = [
  { key: "bank_name", label: "Bank" },
  { key: "bank_account_name", label: "Account name" },
  { key: "bank_iban", label: "IBAN", hint: "e.g. MT84 MALT 0110 0001 2345 MTLC AST0 01S" },
  { key: "bank_bic", label: "BIC / SWIFT" },
];

/** Admin → Company & PDF: the details printed on every quote, the logo, defaults, and whether quotes may be sent. */
export function CompanyView({
  settings,
  logoUrl,
  peopleNames,
  vatRates,
}: {
  settings: CompanySettings;
  logoUrl: string | null;
  peopleNames: Record<string, string>;
  vatRates: { code: string; label: string; rate: number }[];
}) {
  const router = useRouter();
  const [v, setV] = useState(() => ({
    ...Object.fromEntries([...COMPANY, ...BANK].map((f) => [f.key, (settings[f.key] as string | null) ?? ""])),
    default_validity_days: String(settings.default_validity_days),
    default_payment_terms: settings.default_payment_terms ?? "",
    pdf_footer: settings.pdf_footer ?? "",
    vat_signoff_note: settings.vat_signoff_note ?? "",
  }) as Record<string, string>);
  const [confirm, setConfirm] = useState(!!settings.details_confirmed_at);
  const [vatOk, setVatOk] = useState(!!settings.vat_signed_off_at);
  const [sending, setSending] = useState(settings.sending_enabled);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const missing = [!v.registered_name.trim() && "registered name", !v.vat_number.trim() && "VAT number", !v.address.trim() && "address"].filter(Boolean) as string[];
  const canSend = confirm && vatOk && missing.length === 0;

  async function save() {
    setBusy(true);
    const res = await saveCompanySettings({
      ...Object.fromEntries([...COMPANY, ...BANK].map((f) => [f.key, v[f.key as string]])),
      default_validity_days: Number(v.default_validity_days),
      default_payment_terms: v.default_payment_terms,
      pdf_footer: v.pdf_footer,
      confirm_details: confirm,
      vat_signed_off: vatOk,
      vat_signoff_note: v.vat_signoff_note,
      sending_enabled: sending && canSend,
    });
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message ?? "Saved");
    router.refresh();
  }

  async function uploadLogo(file: File) {
    setLogoBusy(true);
    try {
      const t = await logoUploadTicket({ name: file.name, size: file.size, type: file.type });
      if (!t.ok) return toast.error(t.error);
      const up = await createClient().storage.from("quotes").uploadToSignedUrl(t.path, t.token, file, { contentType: file.type });
      if (up.error) return toast.error(up.error.message);
      const res = await setCompanyLogo(t.path);
      if (!res.ok) return toast.error(res.error);
      toast.success(res.message ?? "Logo saved");
      setConfirm(false);
      router.refresh();
    } finally {
      setLogoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const field = (f: Field) => (
    <FormField key={f.key} id={`co-${f.key}`} label={f.label} hint={(v[f.key as string] ?? "").trim() ? f.hint : `Empty: the PDF prints "${placeholder(f.label)}"`}>
      {f.long ? (
        <Textarea rows={3} value={v[f.key as string]} onChange={(e) => set(f.key as string, e.target.value)} className="text-base md:text-sm" />
      ) : (
        <Input type={f.type ?? "text"} inputMode={f.inputMode} value={v[f.key as string]} onChange={(e) => set(f.key as string, e.target.value)} className="h-11 text-base md:text-sm" />
      )}
    </FormField>
  );

  return (
    <div className="grid gap-5 pb-24">
      <div role="status" className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${settings.sending_enabled ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" : "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"}`}>
        {settings.sending_enabled ? <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />}
        <div>
          <p className="font-semibold">{settings.sending_enabled ? "Quotes can be sent to clients" : "Sending quotes is off"}</p>
          <p>
            {settings.sending_enabled
              ? "The company details were confirmed and the VAT rates signed off. Changing a detail turns sending off until it is confirmed again."
              : "Staff can build, approve and preview quotes (marked DRAFT), but not send them until the real company details are entered and confirmed and the accountant has signed off the VAT rates."}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Company details</CardTitle>
          <CardDescription>Printed on every quote. Nothing is filled in for you — empty details print as a clearly marked placeholder.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">{COMPANY.map(field)}</CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logo</CardTitle>
          <CardDescription>PNG or JPEG, up to 2 MB. Without one, the PDF shows the Orion logo the app uses.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="Company logo" className="h-14 max-w-[220px] rounded border bg-white object-contain p-1" />
          ) : (
            <span className="text-sm text-muted-foreground">No logo uploaded.</span>
          )}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="sr-only" id="co-logo" onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
          <Button variant="outline" className="h-11" disabled={logoBusy} onClick={() => fileRef.current?.click()}>
            {logoBusy ? <Loader2 className="animate-spin" aria-hidden /> : <ImageUp aria-hidden />} {logoUrl ? "Change logo" : "Upload logo"}
          </Button>
          {logoUrl && (
            <Button
              variant="ghost"
              className="h-11"
              disabled={logoBusy}
              onClick={async () => {
                const r = await setCompanyLogo(null);
                if (!r.ok) return toast.error(r.error);
                setConfirm(false);
                router.refresh();
              }}
            >
              <Trash2 aria-hidden /> Remove
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bank details</CardTitle>
          <CardDescription>Printed at the end of every quote for payments.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">{BANK.map(field)}</CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quote defaults</CardTitle>
          <CardDescription>Used when someone starts a new quote. They can change them on each quote. Standard wording lives in the terms library (CRM → Quote terms).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <FormField id="co-validity" label="Valid for (days)" hint="A new quote is valid this many days from today">
            <Input type="number" inputMode="numeric" min={1} max={365} value={v.default_validity_days} onChange={(e) => set("default_validity_days", e.target.value)} className="h-11 w-32 text-base md:text-sm" />
          </FormField>
          <FormField id="co-payment" label="Payment terms">
            <Textarea rows={3} value={v.default_payment_terms} onChange={(e) => set("default_payment_terms", e.target.value)} className="text-base md:text-sm" />
          </FormField>
          <FormField id="co-footer" label="PDF footer" hint="A short line at the bottom of every page (optional)">
            <Input value={v.pdf_footer} onChange={(e) => set("pdf_footer", e.target.value)} className="h-11 text-base md:text-sm" />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Before quotes can be sent</CardTitle>
          <CardDescription>All three are needed. Each one is recorded with your name in the audit log.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <label className="flex min-h-11 items-start gap-3">
            <Switch checked={confirm} onCheckedChange={setConfirm} aria-describedby="co-confirm-hint" className="mt-0.5" />
            <span>
              <span className="font-medium">The company and bank details above are correct</span>
              <span id="co-confirm-hint" className="block text-sm text-muted-foreground">
                {settings.details_confirmed_at
                  ? `Confirmed ${when(settings.details_confirmed_at)}${settings.details_confirmed_by ? ` by ${peopleNames[settings.details_confirmed_by] ?? "an administrator"}` : ""}.`
                  : "Not confirmed yet."}
                {missing.length > 0 && ` Still missing: ${missing.join(", ")}.`}
              </span>
            </span>
          </label>
          <div className="grid gap-2">
            <label className="flex min-h-11 items-start gap-3">
              <Switch checked={vatOk} onCheckedChange={setVatOk} aria-describedby="co-vat-hint" className="mt-0.5" />
              <span>
                <span className="font-medium">The accountant has signed off the VAT rates</span>
                <span id="co-vat-hint" className="block text-sm text-muted-foreground">
                  {settings.vat_signed_off_at
                    ? `Signed off ${when(settings.vat_signed_off_at)}${settings.vat_signed_off_by ? `, recorded by ${peopleNames[settings.vat_signed_off_by] ?? "an administrator"}` : ""}.`
                    : "Not signed off yet. The app doesn't check VAT law — only tick this once the accountant has confirmed the rates below and which work each applies to."}{" "}
                  Changing a VAT rate clears it.
                </span>
              </span>
            </label>
            <ul className="ml-14 flex flex-wrap gap-2 text-xs" aria-label="VAT rates in use">
              {vatRates.map((r) => (
                <li key={r.code} className="rounded-full border bg-muted/40 px-2.5 py-1">
                  {r.code} · {r.label}
                </li>
              ))}
            </ul>
            <FormField id="co-vat-note" label="Sign-off note" hint="Who signed off and when, e.g. the accountant's email of 12 January">
              <Input value={v.vat_signoff_note} onChange={(e) => set("vat_signoff_note", e.target.value)} className="h-11 text-base md:text-sm" />
            </FormField>
          </div>
          <label className="flex min-h-11 items-start gap-3">
            <Switch checked={sending && canSend} disabled={!canSend} onCheckedChange={setSending} aria-describedby="co-send-hint" className="mt-0.5" />
            <span>
              <span className="font-medium">Allow sending quotes to clients</span>
              <span id="co-send-hint" className="block text-sm text-muted-foreground">
                {canSend ? "Email, WhatsApp, link and download for people with the send right." : "Needs the details confirmed, the VAT sign-off, and the registered name, VAT number and address."}
              </span>
            </span>
          </label>
        </CardContent>
      </Card>

      <div className="sticky bottom-20 z-10 flex justify-end md:bottom-4">
        <Button className="h-11 min-w-32 shadow-lg" disabled={busy} onClick={save}>
          {busy && <Loader2 className="animate-spin" aria-hidden />} Save
        </Button>
      </div>
    </div>
  );
}
