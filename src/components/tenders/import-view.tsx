"use client";

import { Copy, FileUp, KeyRound, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { createImportToken, previewImport, revokeImportToken, runImport } from "@/app/(app)/tenders/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import type { ImportLog, TokenRow } from "@/lib/data/tenders";
import { TONE } from "@/lib/status";
import { FIELD_LABEL, IMPORT_ACTION_LABEL, IMPORT_LIMIT, parseImport, SOURCES, summarise, when, type ImportResult, type ImportRow } from "@/lib/tenders";

const ACTION_TONE: Record<ImportResult["action"], string> = { new: TONE.success, updated: TONE.info, unchanged: TONE.neutral, cancelled: TONE.alert, error: TONE.warning };

const EXAMPLE = `Reference,Title,Authority,Category,Estimate,Clarifications,Deadline,URL,Fit score,Why it fits
CT 2027/012,CCTV at Mater Dei car park,Ministry for Health,CCTV,48500,01/03/2027 12:00,10/03/2027 12:00,https://www.etenders.gov.mt/…,80,Our core CCTV work`;

/**
 * Bring in Scott's list: paste or choose a CSV / JSON file → Check (nothing is saved) → Import. Known
 * tenders (same source and reference) are updated, never added twice; cancellations are noticed; people
 * following a tender are told what changed.
 */
export function ImportView({ logs, tokens, isAdmin, names }: { logs: ImportLog[]; tokens: TokenRow[]; isAdmin: boolean; names: Record<string, string> }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [source, setSource] = useState("epps");
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [preview, setPreview] = useState<ImportResult[] | null>(null);
  const [done, setDone] = useState<ImportResult[] | null>(null);
  const [busy, setBusy] = useState<"check" | "import" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const reset = () => {
    setRows(null);
    setPreview(null);
    setDone(null);
    setProblem(null);
  };

  const check = async () => {
    reset();
    const parsed = parseImport(text);
    if (parsed.problem) return setProblem(parsed.problem);
    setRows(parsed.rows);
    setIgnored(parsed.ignored);
    setBusy("check");
    const res = await previewImport({ rows: parsed.rows, source, via: fileName ? "upload" : "paste", file_name: fileName });
    setBusy(null);
    if (!res.ok) return setProblem(res.error);
    setPreview(res.data ?? []);
  };

  const commit = async () => {
    if (!rows) return;
    setBusy("import");
    const res = await runImport({ rows, source, via: fileName ? "upload" : "paste", file_name: fileName });
    setBusy(null);
    if (!res.ok) return setProblem(res.error);
    const n = summarise(res.data ?? []);
    toast.success(`Imported: ${n.new} new, ${n.updated} updated, ${n.cancelled} cancelled`);
    setDone(res.data ?? []);
    setPreview(null);
    router.refresh();
  };

  const counts = preview ? summarise(preview) : null;
  const willChange = counts ? counts.new + counts.updated + counts.cancelled : 0;
  const results = done ?? preview;

  return (
    <div className="grid gap-5">
      <section className="grid gap-3 rounded-xl border bg-card p-4" data-import-form>
        <h2 className="font-semibold">1. The list</h2>
        <p className="text-sm text-muted-foreground">
          Paste rows from a spreadsheet (with the header row) or JSON, or choose a .csv / .json file. Up to {IMPORT_LIMIT} tenders. Dates are Malta time (e.g. 10/03/2027 12:00); amounts are euro excl. VAT.
        </p>
        <div className="grid gap-2 sm:grid-cols-[auto_1fr] sm:items-center">
          <label className="text-sm font-medium" htmlFor="imp-source">
            Where it&apos;s from
          </label>
          <NativeSelect id="imp-source" value={source} onChange={(e) => setSource(e.target.value)} className="sm:max-w-xs" data-import-source>
            {SOURCES.filter((s) => s.value !== "manual").map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Textarea
          rows={8}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setFileName(null);
            reset();
          }}
          placeholder={EXAMPLE}
          className="font-mono text-base md:text-sm"
          aria-label="Tenders to import"
          data-import-text
        />
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.json,.txt,text/csv,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 2_000_000) return void toast.error("Files up to 2 MB");
              setText(await f.text());
              setFileName(f.name);
              reset();
            }}
            data-import-file
          />
          <Button variant="outline" onClick={() => fileInput.current?.click()}>
            <FileUp aria-hidden /> Choose file
          </Button>
          <Button onClick={check} disabled={!text.trim() || !!busy} data-import-check>
            {busy === "check" && <Loader2 className="animate-spin" aria-hidden />} Check
          </Button>
          {fileName && <span className="self-center text-sm text-muted-foreground">{fileName}</span>}
        </div>
        {problem && (
          <p className="text-sm text-destructive" role="alert" data-import-problem>
            {problem}
          </p>
        )}
        {ignored.length > 0 && <p className="text-sm text-muted-foreground">Columns not used: {ignored.join(", ")}</p>}
      </section>

      {results && (
        <section className="grid gap-3 rounded-xl border bg-card p-4" data-import-results={done ? "done" : "preview"}>
          <h2 className="font-semibold">{done ? "3. Imported" : "2. Check before importing"}</h2>
          <p className="text-sm" data-import-summary>
            {(() => {
              const n = summarise(results);
              return `${n.new} new · ${n.updated} updated · ${n.cancelled} cancelled · ${n.unchanged} no change · ${n.error} with a problem`;
            })()}
          </p>
          <ul className="grid gap-2 text-sm">
            {results.map((r) => (
              <li key={r.row_no} className="grid gap-1 rounded-lg border p-2" data-import-row={r.action}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">Row {r.row_no}</span>
                  <StatusBadge label={IMPORT_ACTION_LABEL[r.action]} tone={ACTION_TONE[r.action]} />
                  <span className="break-all font-medium">{r.reference || "—"}</span>
                  {r.tender_id && done ? (
                    <Link href={`/tenders/${r.tender_id}`} className="min-h-11 break-words text-primary underline-offset-2 hover:underline">
                      {r.title}
                    </Link>
                  ) : (
                    <span className="break-words">{r.title}</span>
                  )}
                </div>
                {r.action === "updated" && r.changes && Object.keys(r.changes).length > 0 && (
                  <span className="text-muted-foreground">Changes: {Object.keys(r.changes).map((k) => FIELD_LABEL[k] ?? k).join(", ")}</span>
                )}
                {r.message && <span className={r.action === "error" ? "text-destructive" : "text-muted-foreground"}>{r.message}</span>}
              </li>
            ))}
          </ul>
          {!done && (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={commit} disabled={!!busy || willChange === 0} data-import-commit>
                {busy === "import" && <Loader2 className="animate-spin" aria-hidden />}
                {willChange === 0 ? "Nothing to import" : `Import ${willChange} ${willChange === 1 ? "tender" : "tenders"}`}
              </Button>
              {counts && counts.error > 0 && <span className="text-sm text-muted-foreground">Rows with a problem are skipped.</span>}
            </div>
          )}
        </section>
      )}

      {logs.length > 0 && (
        <section className="grid gap-2 rounded-xl border bg-card p-4">
          <h2 className="font-semibold">Recent imports</h2>
          <ul className="grid gap-1 text-sm">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 border-b py-2 last:border-0">
                <span>
                  {when(l.created_at)} · {l.via === "token" ? `feed${l.file_name ? ` (${l.file_name})` : ""}` : (l.file_name ?? l.via)}
                  {l.imported_by && names[l.imported_by] ? ` · ${names[l.imported_by]}` : ""}
                </span>
                <span className="text-muted-foreground">
                  {l.added} new · {l.updated} updated · {l.cancelled} cancelled{l.errors ? ` · ${l.errors} problems` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isAdmin && <Tokens tokens={tokens} />}
    </div>
  );
}

function Tokens({ tokens }: { tokens: TokenRow[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [source, setSource] = useState("epps");
  const [made, setMade] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4" data-import-tokens>
      <h2 className="flex items-center gap-2 font-semibold">
        <KeyRound className="size-4" aria-hidden /> Feed tokens (administrators)
      </h2>
      <p className="text-sm text-muted-foreground">
        If Scott runs a script or spreadsheet that sends the list automatically, give it a token. It can only add and update tenders — it reads nothing back. Revoke it any time.
      </p>
      <form
        className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const res = await createImportToken({ name, source });
          setBusy(false);
          if (!res.ok) return void toast.error(res.error);
          setMade(res.data?.token ?? null);
          setName("");
          router.refresh();
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Scott's e-PPS sheet" aria-label="Token name" maxLength={80} data-token-name />
        <NativeSelect value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
          {SOURCES.filter((s) => s.value !== "manual").map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" disabled={busy || !name.trim()} data-token-create>
          Make token
        </Button>
      </form>
      {made && (
        <div className="grid gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-token-made>
          <p className="font-medium">Copy it now — it won&apos;t be shown again.</p>
          <code className="break-all rounded bg-background p-2 font-mono">{made}</code>
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={async () => {
              await navigator.clipboard.writeText(made).catch(() => {});
              toast.success("Copied");
            }}
          >
            <Copy aria-hidden /> Copy
          </Button>
          <p>
            Send the list with <code>POST /api/tenders/import</code>, header <code>Authorization: Bearer &lt;token&gt;</code>, body JSON (<code>[{"{"}&quot;reference&quot;: …{"}"}]</code>) or CSV (<code>Content-Type: text/csv</code>).
          </p>
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0" data-token={t.revoked_at ? "revoked" : "live"}>
              <span>
                {t.name} <span className="text-muted-foreground">· made {when(t.created_at)} · {t.last_used_at ? `last used ${when(t.last_used_at)}` : "not used yet"}</span>
              </span>
              {t.revoked_at ? (
                <span className="text-muted-foreground">Revoked {when(t.revoked_at)}</span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    const res = await revokeImportToken(t.id);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success(res.message ?? "Revoked");
                    router.refresh();
                  }}
                  data-token-revoke
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
