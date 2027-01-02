"use client";

import { PhotoTileMarkup } from "@/components/markup/markup";
import { AlertCircle, Camera, FolderKanban, ImagePlus, Loader2, Plus, Send, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { editMaterialRequest, loadSuppliers } from "@/app/(app)/materials/actions";
import { useOutbox } from "@/components/diary/outbox-provider";
import { Button } from "@/components/ui/button";
import { afterClick, Field, useDirty, useValidation } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { QuickDate } from "@/components/forms/quick-date";
import { SearchPicker } from "@/components/forms/search-picker";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { todayISO } from "@/lib/board";
import { processPhoto, type ProcessedPhoto } from "@/lib/images/compress";
import { pushRecent } from "@/lib/recents";
import { cn } from "@/lib/utils";
import { materialFormErrors } from "@/lib/validation/material-form";
import { MAX_MATERIAL_PHOTOS } from "@/lib/validation/materials";
import { COMMON_UNITS, type Product } from "@/types/materials";
import { mergeProducts } from "@/lib/product-search";
import { ProductPicker } from "./product-picker";
import { AppliedTemplateNote, UseTemplateButton, useTemplateLink } from "@/components/templates/template-picker";
import { maltaToday, parseBody, resolveRelDate, summarize, type MaterialBody, type Summary, type TemplateRow } from "@/lib/templates/model";

const PRODUCTS_CACHE = "orion:products";
/** The product list is kept on the phone so the picker works without signal. */
export function cachedProducts(): Product[] {
  try {
    return JSON.parse(localStorage.getItem(PRODUCTS_CACHE) ?? "[]") as Product[];
  } catch {
    return [];
  }
}
export function rememberProducts(list: Product[]) {
  try {
    localStorage.setItem(PRODUCTS_CACHE, JSON.stringify(list));
  } catch {
    /* storage full or unavailable */
  }
}

export type MaterialFormItem = {
  name: string;
  quantity: string;
  unit: string;
  note: string;
  product_id?: string | null;
  /** The worker's suggestion: "" = let the manager decide. */
  suggested_source?: "" | "stores" | "supplier";
  suggested_supplier?: string;
  /** This screen only: keeps each row's boxes attached to their row when one is removed. */
  rowKey?: string;
};

let rowSeq = 0;
const withRowKey = (it: MaterialFormItem): MaterialFormItem => (it.rowKey ? it : { ...it, rowKey: `row-${++rowSeq}` });

const SUPPLIERS_CACHE = "orion:suppliers";
/** Supplier names used before (kept on the phone so suggestions work without signal). */
export function useSuppliers(enabled = true) {
  const [list, setList] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem(SUPPLIERS_CACHE) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (!enabled) return;
    loadSuppliers()
      .then((res) => {
        if (!res.ok || !res.data) return;
        setList(res.data);
        try {
          localStorage.setItem(SUPPLIERS_CACHE, JSON.stringify(res.data));
        } catch {
          /* storage full or unavailable */
        }
      })
      .catch(() => {
        /* offline: keep the saved list */
      });
  }, [enabled]);
  return list;
}
export type MaterialFormStart = {
  /** "new" (also used for Reorder), or "edit" an existing request that's still waiting. */
  mode: "new" | "edit";
  requestId?: string;
  copiedFrom?: string | null;
  items?: MaterialFormItem[];
  needed_by?: string | null;
  urgent?: boolean;
  delivery_note?: string | null;
  /** From a won quote's material draft (0083). */
  quoteDraftId?: string | null;
};
type Project = { id: string; name: string };

const blank = (): MaterialFormItem => withRowKey({ name: "", quantity: "", unit: "pcs", note: "", product_id: null, suggested_source: "", suggested_supplier: "" });

/** New / reorder / edit a material request. New requests go through the phone's outbox (works offline). */
export function MaterialForm({
  open,
  onClose,
  projects,
  projectId: fixedProject,
  start,
  onSaved,
  products: productList,
}: {
  /** The product catalogue (falls back to the copy saved on this phone). */
  products?: Product[];
  open: boolean;
  onClose: () => void;
  /** Projects to choose from (when not opened from inside a project). */
  projects?: Project[];
  projectId?: string;
  start: MaterialFormStart;
  onSaved?: () => void;
}) {
  const { enqueueMaterial } = useOutbox();
  const [catalogue] = useState<Product[]>(() => (productList?.length ? productList : typeof window === "undefined" ? [] : cachedProducts()));
  // Products the server search found beyond the phone's list are kept on the phone for next time (and offline).
  const keepFound = useCallback((found: Product[]) => rememberProducts(mergeProducts(cachedProducts(), found)), []);
  const [projectId, setProjectId] = useState(fixedProject ?? (projects?.length === 1 ? projects[0].id : ""));
  const [items, setItems] = useState<MaterialFormItem[]>(() => (start.items?.length ? start.items.map(withRowKey) : [blank()]));
  const [neededBy, setNeededBy] = useState(start.needed_by ?? "");
  const [urgent, setUrgent] = useState(start.urgent ?? false);
  const [note, setNote] = useState(start.delivery_note ?? "");
  const [photos, setPhotos] = useState<ProcessedPhoto[]>([]);
  const [processing, setProcessing] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const editing = start.mode === "edit";
  const projectName = projects?.find((p) => p.id === projectId)?.name ?? "";
  const suppliers = useSuppliers(open);

  /**
   * A Material request template fills the items, notes, urgency and a suggested needed-by date (shown as a
   * real date to confirm). The project is never taken from it. Nothing is sent until Send is pressed.
   */
  const [applied, setApplied] = useState<{ name: string; summary: Summary } | null>(null);
  const fresh = !editing && !start.copiedFrom;
  function applyTemplate(t: TemplateRow) {
    if (!fresh) return;
    const p = parseBody("material_request", t.body);
    if (!p.ok) return void toast.error(p.error);
    const b = p.body as MaterialBody;
    setItems(b.items.map((it) => withRowKey({ name: it.name, quantity: String(it.quantity), unit: it.unit, note: it.note, product_id: it.product_id, suggested_source: "", suggested_supplier: "" })));
    setUrgent(b.urgent);
    setNote(b.delivery_note);
    setNeededBy(resolveRelDate(b.needed_in, maltaToday()) ?? "");
    setApplied({ name: t.name, summary: summarize("material_request", t.body) });
  }
  useTemplateLink("material_request", applyTemplate);

  const setItem = (i: number, patch: Partial<MaterialFormItem>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_MATERIAL_PHOTOS - photos.length - processing;
    const list = Array.from(files).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)).slice(0, Math.max(0, room));
    if (files.length > room) toast.warning(`You can add up to ${MAX_MATERIAL_PHOTOS} photos.`);
    setProcessing((n) => n + list.length);
    for (const f of list) {
      try {
        const p = await processPhoto(f);
        setPhotos((ps) => [...ps, p]);
      } catch {
        toast.error(`Couldn't read ${f.name}.`);
      } finally {
        setProcessing((n) => n - 1);
      }
    }
  }

  // Worked out on every render; shown once Send was tapped, or for a row you filled in part of and left.
  const errors = materialFormErrors({ needProject: !fixedProject, projectId, items });
  const v = useValidation(errors);
  const err = v.error;
  const dirty = useDirty({ projectId, items, neededBy, urgent, note, photos: photos.length }, sentCount);

  /** "Send" or "Send & add another" (keeps the project, needed-by and delivery details for the next one). */
  async function submit(again = false) {
    setError(null);
    if (!v.check()) return;
    if (processing) return setError("Please wait — photos are still being prepared.");
    const filled = items.filter((it) => it.name.trim() || it.quantity.trim());
    const clean = filled.map((it) => ({
      name: it.name.trim(),
      quantity: Number(it.quantity),
      unit: it.unit || "pcs",
      note: it.note.trim() || null,
      product_id: it.product_id ?? null,
      // Only sent when the worker chose one (so it still works before database update 0051).
      ...(it.suggested_source === "stores" ? { suggested_source: "stores" as const } : {}),
      ...(it.suggested_source === "supplier" && it.suggested_supplier?.trim() ? { suggested_source: "supplier" as const, suggested_supplier: it.suggested_supplier.trim() } : {}),
    }));
    setSaving(true);
    try {
      if (editing && start.requestId) {
        const res = await editMaterialRequest(start.requestId, { needed_by: neededBy || null, urgent, delivery_note: note || null, items: clean });
        if (!res.ok) return setError(res.error);
        toast.success("Request updated");
      } else {
        await enqueueMaterial({
          client_ref: crypto.randomUUID(),
          project_id: fixedProject ?? projectId,
          project_name: projectName,
          needed_by: neededBy || null,
          urgent,
          delivery_note: note.trim() || null,
          items: clean,
          copied_from: start.copiedFrom ?? null,
          ...(start.quoteDraftId ? { quote_draft_id: start.quoteDraftId } : {}),
          photos: photos.map((p) => ({ id: p.id, full: p.full, thumb: p.thumb, width: p.width, height: p.height, uploaded: false, ...(p.markedOf ? { marked: true } : {}) })),
        });
        photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        toast.success("Request saved — sending now");
        if (!fixedProject && projectId) pushRecent("projects", projectId);
      }
      onSaved?.();
      if (again && !editing) {
        // Next request for the same project: the items, photos and urgency start fresh.
        setItems([blank()]);
        setApplied(null);
        setPhotos([]);
        setUrgent(false);
        setSentCount((n) => n + 1);
        v.reset();
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>("[data-form-sheet] input[aria-label='Item 1']")?.focus());
        return;
      }
      onClose();
    } catch (e) {
      setError((e as Error).message || "Couldn't save the request on this phone.");
    } finally {
      setSaving(false);
    }
  }

  const title = editing ? "Edit material request" : start.copiedFrom ? "Reorder materials" : "New material request";
  return (
    <FormSheet
      open={open}
      title={title}
      description={
        sentCount > 0
          ? `${sentCount} sent — this is the next one${projectName ? ` for ${projectName}` : ""}.`
          : editing
            ? "You can change it until someone starts handling it."
            : "Say what you need on site. The project's managers are notified straight away."
      }
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit(false);
      }}
      busy={saving}
      dirty={dirty}
      error={error}
      footer={
        <>
          {/* One row on phones too: shorter words there, the full ones on computers. */}
          <SheetCancel />
          {!editing && (
            <Button type="button" variant="outline" onClick={() => void submit(true)} disabled={saving} aria-label="Send & add another" className="max-md:px-2" data-save-another>
              <Plus aria-hidden className="max-md:hidden" />
              <span className="md:hidden">Send &amp; next</span>
              <span className="hidden md:inline">Send &amp; add another</span>
            </Button>
          )}
          <SheetSubmit busy={saving} className="max-md:px-2" data-create-submit>
            {!saving && <Send aria-hidden />} {editing ? "Save changes" : (
              <>
                <span className="md:hidden">Send</span>
                <span className="hidden md:inline">Send request</span>
              </>
            )}
          </SheetSubmit>
        </>
      }
    >
          {fresh && (
            <div className="flex flex-wrap items-center gap-2">
              <UseTemplateButton kind="material_request" onApply={applyTemplate} />
              <span className="text-sm text-muted-foreground">Items you order often.</span>
            </div>
          )}
          {applied && <AppliedTemplateNote name={applied.name} summary={applied.summary} onClear={() => setApplied(null)} />}
          {!fixedProject && (
            <Field id="mf-project" label="Project" required error={err("project")} onTouched={() => v.touch("project")}>
              <SearchPicker
                items={(projects ?? []).map((p) => ({ id: p.id, label: p.name, icon: FolderKanban }))}
                value={projectId || null}
                onChange={(id) => setProjectId(id ?? "")}
                placeholder="Choose the project"
                title="Which project?"
                searchPlaceholder="Find a project"
                recentKey="projects"
                icon={FolderKanban}
                clearable={false}
                disabled={editing}
                onDismiss={() => afterClick(() => v.touch("project"))}
              />
            </Field>
          )}

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">
              What do you need?
              <span className="text-destructive" aria-hidden>
                {" "}
                *
              </span>
              <span className="sr-only"> (required)</span>
            </legend>
            {err("items") && (
              <p className="flex items-start gap-1.5 text-sm text-destructive" data-invalid>
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {err("items")}
              </p>
            )}
            {items.map((it, i) => (
              <div
                key={it.rowKey ?? i}
                // Leaving a row you filled in part of: say what's missing now, not only on Send.
                onBlur={(e) => {
                  const next = e.relatedTarget as HTMLElement | null;
                  if (e.currentTarget.contains(next)) return; // still in this row
                  if (it.name.trim() || it.quantity.trim()) return afterClick(() => v.touch(`items.${i}.name`, `items.${i}.quantity`));
                  // An empty row left for another box of the form (not Cancel / ✕): say an item is needed.
                  if (next?.closest("[data-form-sheet]") && !next.closest("[data-sheet-cancel], [data-sheet-close]")) afterClick(() => v.touch("items"));
                }}
                data-item-row={i}
                className={cn("grid gap-2 rounded-xl border p-3", (err(`items.${i}.name`) || err(`items.${i}.quantity`)) && "border-destructive")} data-invalid={err(`items.${i}.name`) || err(`items.${i}.quantity`) ? "" : undefined}>
                <div className="flex gap-2">
                  <ProductPicker
                    products={catalogue}
                    onFound={keepFound}
                    value={it.name}
                    productId={it.product_id ?? null}
                    label={`Item ${i + 1}`}
                    onChange={({ name, product }) => setItem(i, product ? { name, product_id: product.id, unit: product.unit } : { name, product_id: null })}
                    invalid={!!err(`items.${i}.name`) || (i === 0 && !!err("items"))}
                    onLeaveEmpty={(next) => {
                      // Name left empty in a row with a quantity: say what's missing now (empty rows: see the row).
                      if (!next || next.closest(`[data-item-row="${i}"]`) || !next.closest("[data-form-sheet]") || next.closest("[data-sheet-cancel], [data-sheet-close]")) return;
                      if (it.quantity.trim()) afterClick(() => v.touch(`items.${i}.name`));
                    }}
                  />
                  {items.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} aria-label={`Remove item ${i + 1}`}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    value={it.quantity}
                    onChange={(e) => setItem(i, { quantity: e.target.value.replace(/[^0-9.,]/g, "").replace(",", ".") })}
                    inputMode="decimal"
                    placeholder="Qty"
                    aria-label={`Quantity for item ${i + 1}`}
                    aria-invalid={err(`items.${i}.quantity`) ? true : undefined}
                    className="w-24"
                  />
                  <div className="w-32">
                    <NativeSelect value={COMMON_UNITS.includes(it.unit) ? it.unit : "other"} onChange={(e) => setItem(i, { unit: e.target.value === "other" ? "" : e.target.value })} aria-label={`Unit for item ${i + 1}`}>
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                      <option value="other">Other…</option>
                    </NativeSelect>
                  </div>
                  {!COMMON_UNITS.includes(it.unit) && (
                    <Input value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} placeholder="Unit" aria-label={`Custom unit for item ${i + 1}`} maxLength={20} className="w-24" />
                  )}
                </div>
                {(err(`items.${i}.name`) || err(`items.${i}.quantity`)) && (
                  <p className="flex items-start gap-1.5 text-sm text-destructive">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {[err(`items.${i}.name`), err(`items.${i}.quantity`)]
                        .filter(Boolean)
                        .map((m) => (
                          <span key={m} className="block">
                            {m}
                          </span>
                        ))}
                    </span>
                  </p>
                )}
                <Input value={it.note} onChange={(e) => setItem(i, { note: e.target.value })} placeholder="Note (optional) — size, colour, brand…" aria-label={`Note for item ${i + 1}`} maxLength={300} />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted-foreground">Get it from</span>
                  <div className="w-44">
                    <NativeSelect value={it.suggested_source ?? ""} onChange={(e) => setItem(i, { suggested_source: e.target.value as MaterialFormItem["suggested_source"] })} aria-label={`Where to get item ${i + 1}`}>
                      <option value="">Manager decides</option>
                      <option value="stores">Our stores</option>
                      <option value="supplier">A supplier…</option>
                    </NativeSelect>
                  </div>
                  {it.suggested_source === "supplier" && (
                    <Input
                      value={it.suggested_supplier ?? ""}
                      onChange={(e) => setItem(i, { suggested_supplier: e.target.value })}
                      placeholder="Supplier's name"
                      aria-label={`Supplier for item ${i + 1}`}
                      list="material-suppliers"
                      maxLength={200}
                      className="min-w-40 flex-1"
                    />
                  )}
                </div>
              </div>
            ))}
            <datalist id="material-suppliers">
              {suppliers.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
            <Button type="button" variant="outline" className="justify-self-start" onClick={() => setItems((xs) => [...xs, blank()])} disabled={items.length >= 100}>
              <Plus aria-hidden /> Add another item
            </Button>
          </fieldset>

          <Field id="mf-needed" label="Needed by">
            <QuickDate value={neededBy} onChange={setNeededBy} noneLabel="Any time" min={editing ? undefined : todayISO()} label="Needed by" />
          </Field>
          <label className="flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2">
            <Switch checked={urgent} onCheckedChange={setUrgent} />
            <span className="text-sm font-medium">Urgent</span>
            <span className="text-xs text-muted-foreground">— the managers see it at the top</span>
          </label>

          <Field id="mf-deliver" label="Deliver to / notes" hint="Optional — where on site, who to call.">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Back gate, Level 2 — call Tina on arrival" maxLength={1000} rows={2} />
          </Field>

          {!editing && (
            <div className="grid gap-2">
              <span className="text-sm font-medium">Photos (optional)</span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => camera.current?.click()}>
                  <Camera aria-hidden /> Take photo
                </Button>
                <Button type="button" variant="outline" onClick={() => gallery.current?.click()}>
                  <ImagePlus aria-hidden /> From gallery
                </Button>
                <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} />
                <input ref={gallery} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} />
              </div>
              {(photos.length > 0 || processing > 0) && (
                <ul className="flex flex-wrap gap-2">
                  {photos.map((p) => (
                    <li key={p.id} className="relative size-24 overflow-hidden rounded-lg" data-pending-photo={p.markedOf ? "marked" : "original"}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                      <img src={p.previewUrl} alt={p.markedOf ? "Marked copy" : "Photo"} className="size-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setPhotos((ps) => ps.filter((x) => x.id !== p.id && x.markedOf !== p.id))}
                        className="absolute right-0 top-0 flex size-11 items-center justify-center"
                        aria-label={p.markedOf ? "Remove this marked copy" : "Remove photo"}
                      >
                        <span className="flex size-7 items-center justify-center rounded-full bg-foreground text-background">
                          <X className="size-4" />
                        </span>
                      </button>
                      <PhotoTileMarkup photo={p} photos={photos} onChange={setPhotos} max={MAX_MATERIAL_PHOTOS} />
                    </li>
                  ))}
                  {processing > 0 && (
                    <li className="flex size-20 items-center justify-center rounded-lg bg-muted">
                      <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Preparing photo" />
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}

    </FormSheet>
  );
}
