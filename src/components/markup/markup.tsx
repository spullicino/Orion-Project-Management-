"use client";

import { Highlighter, Loader2, Undo2 } from "lucide-react";
import dynamic from "next/dynamic";
import { Dialog as D } from "radix-ui";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { toast } from "sonner";
import { processPhoto, type ProcessedPhoto } from "@/lib/images/compress";
import { canMarkUp, isMarkedName, withMarked, withoutMarked } from "@/lib/markup";
import { cn } from "@/lib/utils";

// The editor only loads when someone presses Mark up (fetched alongside the photo; see `open`).
const loadEditor = () => import("./markup-editor");
const MarkupEditor = dynamic(() => loadEditor().then((m) => m.MarkupEditor), { ssr: false, loading: () => <MarkupLoading /> });

/**
 * Full-screen "Loading markup…" shown the moment Mark up is pressed, over whatever was open (photo viewer,
 * task, chat), so the screen underneath never flashes while the photo and the editor load.
 */
export function MarkupLoading({ name, onCancel }: { name?: string; onCancel?: () => void }) {
  return (
    <D.Root open onOpenChange={(o) => !o && onCancel?.()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[80] bg-neutral-950" />
        <D.Content
          className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-4 bg-neutral-950 text-white outline-none"
          aria-describedby={undefined}
          onPointerDownOutside={(e) => e.preventDefault()}
          data-markup-loading
        >
          <D.Title className="sr-only">Mark up photo</D.Title>
          <p role="status" className="flex items-center gap-2 text-sm text-white/80">
            <Loader2 className="size-6 animate-spin" aria-hidden /> Loading markup…
          </p>
          {name && <p className="max-w-[80vw] truncate text-xs text-white/50">{name}</p>}
          {onCancel && (
            <button type="button" onClick={onCancel} className="h-11 rounded-lg px-4 text-sm hover:bg-white/10" data-markup-loading-cancel>
              Cancel
            </button>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** What can be marked up: a picked file (before upload) or a saved photo (by address). */
export type MarkupSource = { file: File; name?: string } | { url: string; name: string };
type Open = (src: MarkupSource) => Promise<File | null>;

const Ctx = createContext<Open | null>(null);

/** Marked copy → the picked file it was made from (before upload). */
const ORIGINAL = new WeakMap<File, File>();
export const originalOfFile = (f: File) => ORIGINAL.get(f);
/** Is this picked file a marked copy (made here, or named "… (Marked)")? */
export const isMarkedFile = (f: File) => ORIGINAL.has(f) || isMarkedName(f.name);

/** Mount once (app and client portal). Screens call `useMarkup()` to open the editor. */
export function MarkupProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ src: string; name: string; original?: File } | null>(null);
  const [loading, setLoading] = useState<{ name: string; cancel: () => void } | null>(null);
  const resolver = useRef<((f: File | null) => void) | null>(null);

  const open = useCallback<Open>(async (s) => {
    const name = "file" in s ? (s.name ?? s.file.name) : s.name;
    const original = "file" in s ? s.file : undefined;
    // Cover the screen straight away; Cancel here stops loading and returns to where you were.
    const ctl = new AbortController();
    setLoading({ name, cancel: () => ctl.abort() });
    const cancelled = new Promise<"cancelled">((r) => ctl.signal.addEventListener("abort", () => r("cancelled")));
    const load = async () => {
      // Saved photos are fetched into this page first, so the marked copy can be made from them.
      const [blob] = await Promise.all([
        "file" in s
          ? s.file
          : fetch(s.url, { credentials: "same-origin", signal: ctl.signal }).then((r) => {
              if (!r.ok) throw new Error(String(r.status));
              return r.blob();
            }),
        loadEditor(),
      ]);
      return URL.createObjectURL(blob);
    };
    let src: string;
    try {
      const got = await Promise.race([load(), cancelled]);
      if (got === "cancelled") return null;
      src = got;
    } catch {
      if (!ctl.signal.aborted) toast.error("Couldn't open that photo — check your connection and try again.");
      return null;
    } finally {
      setLoading(null);
    }
    resolver.current?.(null);
    return new Promise<File | null>((resolve) => {
      resolver.current = resolve;
      setState({ src, name, original });
    });
  }, []);

  const finish = (f: File | null) => {
    if (f && state?.original) ORIGINAL.set(f, state.original);
    if (state) URL.revokeObjectURL(state.src);
    setState(null);
    resolver.current?.(f);
    resolver.current = null;
  };

  return (
    <Ctx.Provider value={open}>
      {children}
      {loading && !state && <MarkupLoading name={loading.name} onCancel={loading.cancel} />}
      {state && <MarkupEditor src={state.src} name={state.name} onSave={(f) => finish(f)} onCancel={() => finish(null)} />}
    </Ctx.Provider>
  );
}

/** Opens the markup editor; resolves with the new "(Marked)" copy, or null if cancelled. */
export function useMarkup(): Open {
  const open = useContext(Ctx);
  return open ?? (async () => (toast.error("Markup isn't available here."), null));
}

/** "Marked" label for a marked copy (picked or saved). */
export function MarkedBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-black", className)} data-marked-badge>
      <Highlighter className="size-3" aria-hidden /> Marked
    </span>
  );
}

/**
 * The Mark up button. `overlay`: a round 44px button on a thumbnail; otherwise a small outlined button with
 * the word. `onMarked` gets the new copy (upload it, or add it to the list).
 */
export function MarkUpButton({
  source,
  onMarked,
  overlay = false,
  label = "Mark up",
  className,
}: {
  source: MarkupSource;
  onMarked: (file: File) => void | Promise<void>;
  overlay?: boolean;
  label?: string;
  className?: string;
}) {
  const open = useMarkup();
  const [busy, setBusy] = useState(false);
  const name = "file" in source ? (source.name ?? source.file.name) : source.name;
  const go = async () => {
    setBusy(true);
    try {
      const f = await open(source);
      if (f) await onMarked(f);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void go()}
      disabled={busy}
      aria-label={`${label} ${name}`}
      title={`${label} — draw arrows, circles and labels. The original is kept.`}
      data-markup-open
      className={cn(
        overlay
          ? "flex size-11 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black/80"
          : // Icon only on phones (still 44px, and labelled), so file names keep their room.
            "inline-flex h-11 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-accent max-sm:w-11 max-sm:justify-center max-sm:px-0 md:h-9",
        className,
      )}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Highlighter className="size-4" aria-hidden />}
      {!overlay && <span className="max-sm:sr-only">{label}</span>}
    </button>
  );
}

/**
 * Before upload, for lists of picked files (File[]): originals that are photos get Mark up; a marked copy
 * gets the Marked label and "Use original" (drops the copy — the original stays in the list and is sent).
 */
export function PendingFileMarkup({ file, files, onChange, overlay = false, max }: { file: File; files: File[]; onChange: (next: File[]) => void; overlay?: boolean; /** Most files allowed: a marked copy that doesn't fit isn't added (says so). */ max?: number }) {
  if (isMarkedFile(file) && overlay) {
    // On a thumbnail: the label top-left, "Use original" bottom-left (the ✕ is top-right).
    return (
      <>
        <MarkedBadge className="absolute left-1 top-1" />
        <button
          type="button"
          onClick={() => onChange(withoutMarked(files, file))}
          aria-label={`Use original — remove the marked copy ${file.name}`}
          title="Use original: remove this marked copy (the original photo is still sent)"
          data-use-original
          className="absolute bottom-0 left-0 flex size-11 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black/80"
        >
          <Undo2 className="size-4" aria-hidden />
        </button>
      </>
    );
  }
  if (isMarkedFile(file)) {
    return (
      <span className="inline-flex items-center gap-1">
        <MarkedBadge />
        <button
          type="button"
          onClick={() => onChange(withoutMarked(files, file))}
          aria-label={`Use original — remove the marked copy ${file.name}`}
          title="Use original: remove this marked copy (the original photo is still sent)"
          data-use-original
          className={cn(
            overlay ? "flex size-11 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black/80" : "inline-flex h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-primary hover:underline md:h-9",
          )}
        >
          <Undo2 className="size-4" aria-hidden />
          {!overlay && <span>Use original</span>}
        </button>
      </span>
    );
  }
  if (!canMarkUp(file.type, file.name)) return null;
  const hasCopy = files.some((f) => originalOfFile(f) === file);
  return (
    <MarkUpButton
      source={{ file }}
      overlay={overlay}
      className={overlay ? "absolute bottom-0 left-0" : undefined}
      label={hasCopy ? "Mark up again" : "Mark up"}
      onMarked={(m) => {
        const next = withMarked(files, file, m, originalOfFile);
        if (max && next.length > max) return void toast.error(`Up to ${max} files — remove one to add the marked copy.`);
        onChange(next);
      }}
    />
  );
}

/**
 * Before upload, for the offline photo forms (Daily Update, Materials): Mark up makes a marked copy that is
 * queued like any photo, right after its original (both are sent). A copy shows Marked and "Use original".
 */
export function PhotoTileMarkup({
  photo,
  photos,
  onChange,
  max,
}: {
  photo: ProcessedPhoto;
  photos: ProcessedPhoto[];
  onChange: (next: ProcessedPhoto[]) => void;
  max?: number;
}) {
  const originalOf = (x: ProcessedPhoto) => (x.markedOf ? photos.find((o) => o.id === x.markedOf) : undefined);
  if (photo.markedOf) {
    return (
      <>
        <MarkedBadge className="absolute left-1 top-1" />
        <button
          type="button"
          onClick={() => (URL.revokeObjectURL(photo.previewUrl), onChange(withoutMarked(photos, photo)))}
          aria-label="Use original — remove this marked copy"
          title="Use original: remove this marked copy (the original photo is still sent)"
          data-use-original
          className="absolute bottom-0 left-0 flex size-11 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black/80"
        >
          <Undo2 className="size-4" aria-hidden />
        </button>
      </>
    );
  }
  const hasCopy = photos.some((x) => x.markedOf === photo.id);
  return (
    <MarkUpButton
      overlay
      className="absolute bottom-0 left-0"
      label={hasCopy ? "Mark up again" : "Mark up"}
      source={{ file: new File([photo.full], `photo-${photo.id.slice(0, 8)}.jpg`, { type: "image/jpeg" }) }}
      onMarked={async (m) => {
        const p = await processPhoto(m);
        const copy: ProcessedPhoto = { ...p, markedOf: photo.id };
        const old = photos.find((x) => x.markedOf === photo.id);
        const next = withMarked(photos, photo, copy, originalOf);
        if (max && next.length > max) {
          URL.revokeObjectURL(copy.previewUrl);
          return void toast.error(`Up to ${max} photos — remove one to add the marked copy.`);
        }
        if (old) URL.revokeObjectURL(old.previewUrl);
        onChange(next);
      }}
    />
  );
}
