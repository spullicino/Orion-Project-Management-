"use client";

/**
 * TEMPORARY (Prompts 10E–10F) — a typing log for the material item boxes (and, to compare, their
 * Note boxes), to see exactly what an iPhone keyboard sends when a space goes missing. Off unless the
 * page is opened with ?typinglog=1 (it stays on in that tab until ?typinglog=0). Nothing is sent
 * anywhere: the log stays on the phone; the person reads it in the panel, or downloads / shares /
 * copies it. Remove once the cause is confirmed.
 */
import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { Input } from "@/components/ui/input";

const FLAG = "orion:typinglog";
/** Only the latest lines are kept — enough for a few rows of typing. */
export const MAX = 600;
const lines: string[] = [];
if (typeof window !== "undefined") (window as unknown as { __orionTypingLog: string[] }).__orionTypingLog = lines;
const listeners = new Set<() => void>();
const push = (s: string) => {
  lines.push(`${(performance.now() / 1000).toFixed(3)} ${s}`);
  if (lines.length > MAX) lines.splice(0, lines.length - MAX);
  listeners.forEach((l) => l());
};

export function typingLogOn(): boolean {
  if (typeof window === "undefined") return false;
  const q = new URLSearchParams(location.search).get("typinglog");
  if (q === "1") sessionStorage.setItem(FLAG, "1");
  if (q === "0") sessionStorage.removeItem(FLAG);
  return sessionStorage.getItem(FLAG) === "1";
}

/** Records what happens in one box: keys, text input, composition, focus, selection and any script writes. */
export function useTypingLog(ref: RefObject<HTMLInputElement | null>, label: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !typingLogOn()) return;
    const v = () => JSON.stringify(el.value);
    const sel = () => `${el.selectionStart}-${el.selectionEnd}`;
    const on = (type: string, fn: (e: Event) => string) => {
      const h = (e: Event) => {
        const before = fn(e);
        // After the app has handled it: was it cancelled, and what's in the box now?
        setTimeout(() => push(`${label} ${type} ${before}${e.defaultPrevented ? " PREVENTED" : ""} → ${v()} sel ${sel()}`), 0);
      };
      el.addEventListener(type, h, true);
      return () => el.removeEventListener(type, h, true);
    };
    const offs = [
      on("keydown", (e) => { const k = e as KeyboardEvent; return `key=${JSON.stringify(k.key)} code=${k.code} kc=${k.keyCode} comp=${k.isComposing} at ${v()}`; }),
      on("beforeinput", (e) => { const i = e as InputEvent; return `${i.inputType} data=${JSON.stringify(i.data)} comp=${i.isComposing} at ${v()}`; }),
      on("input", (e) => { const i = e as InputEvent; return `${i.inputType} data=${JSON.stringify(i.data)}`; }),
      on("compositionstart", () => ""),
      on("compositionupdate", (e) => JSON.stringify((e as CompositionEvent).data)),
      on("compositionend", (e) => JSON.stringify((e as CompositionEvent).data)),
      on("focus", () => ""),
      on("blur", (e) => `to ${((e as FocusEvent).relatedTarget as HTMLElement | null)?.getAttribute?.("aria-label") ?? (e as FocusEvent).relatedTarget?.constructor.name ?? "nothing"}`),
    ];
    // Any script writing into the box (React or anything else) — with where it came from.
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    const own = Object.getOwnPropertyDescriptor(el, "value");
    const base = own ?? proto;
    Object.defineProperty(el, "value", {
      configurable: true,
      get() { return base.get!.call(this); },
      set(x: string) {
        const was = base.get!.call(this);
        if (was !== x) push(`${label} SCRIPT WRITE ${JSON.stringify(was)} → ${JSON.stringify(x)} ${(new Error().stack ?? "").split("\n").slice(2, 4).map((s) => s.trim()).join(" < ")}`);
        base.set!.call(this, x);
      },
    });
    // Attributes that really change while typing (React re-sets unchanged ones on every render — skipped).
    const seen = new Map<string, string | null>([...el.attributes].map((x) => [x.name, x.value]));
    const mo = new MutationObserver((ms) =>
      ms.forEach((m) => {
        const name = m.attributeName!;
        const now = el.getAttribute(name);
        if (name === "value" || seen.get(name) === now || (!seen.has(name) && now === null)) return;
        seen.set(name, now);
        push(`${label} attr ${name}=${JSON.stringify(now)}`);
      }),
    );
    mo.observe(el, { attributes: true });
    // The cursor jumping somewhere other than where the typing is (the end, normally) — not every move.
    const onSel = () => {
      if (document.activeElement !== el) return;
      if (el.selectionStart !== el.value.length || el.selectionEnd !== el.value.length) push(`${label} cursor ${sel()} of ${el.value.length}`);
    };
    document.addEventListener("selectionchange", onSel);
    const onScroll = (e: Event) => document.activeElement === el && push(`scroll ${(e.target as HTMLElement).dataset?.formBody !== undefined ? "form" : (e.target as HTMLElement).nodeName ?? "page"}`);
    document.addEventListener("scroll", onScroll, true);
    const vv = window.visualViewport;
    let lastVv = "";
    const onVv = () => {
      const now = `${Math.round(vv!.height)}@${Math.round(vv!.offsetTop)}`;
      if (document.activeElement === el && now !== lastVv) push(`${label} viewport ${now}`);
      lastVv = now;
    };
    vv?.addEventListener("resize", onVv);
    return () => {
      offs.forEach((o) => o());
      mo.disconnect();
      document.removeEventListener("selectionchange", onSel);
      document.removeEventListener("scroll", onScroll, true);
      vv?.removeEventListener("resize", onVv);
      if (own) Object.defineProperty(el, "value", own);
      else delete (el as unknown as Record<string, unknown>).value;
    };
  }, [ref, label]);
}

/** Also note what the product list found for what was typed (to check the search on the phone). */
export function logSearch(label: string, text: string, found: string[], total = found.length, catalogue = 0) {
  if (typingLogOn()) push(`${label} search ${JSON.stringify(text)} → ${total} of ${catalogue} products ${JSON.stringify(found.slice(0, 3))}`);
}

/** An input whose typing is logged too (the Note box, to compare with the item box). */
export function LoggedInput(props: ComponentProps<typeof Input>) {
  const ref = useRef<HTMLInputElement>(null);
  useTypingLog(ref, String(props["aria-label"] ?? "box"));
  return <Input ref={ref} {...props} />;
}

const attrs = (label: string) => {
  const el = document.querySelector<HTMLInputElement>(`[data-form-sheet] input[aria-label="${label}"]`);
  if (!el) return `${label}: (not on screen)`;
  return `${label}: ` + [...el.attributes].filter((a) => a.name !== "class").map((a) => `${a.name}=${JSON.stringify(a.value.slice(0, 60))}`).join(" ");
};

/** What's at the top of the exported log: which build, which phone, and how the two boxes are set up. */
export function logHeader(): string {
  const vv = window.visualViewport;
  return [
    `Orion typing log · ${new Date().toISOString()}`,
    `build ${process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"} · page ${location.pathname}`,
    `device ${navigator.userAgent}`,
    `screen ${screen.width}x${screen.height} @${devicePixelRatio}x · viewport ${innerWidth}x${innerHeight}${vv ? ` · visible ${Math.round(vv.width)}x${Math.round(vv.height)}` : ""} · ${navigator.onLine ? "online" : "offline"} · touch ${navigator.maxTouchPoints}`,
    attrs("Item 1"),
    attrs("Note for item 1"),
    `${lines.length} lines (latest ${MAX} kept)`,
    "—",
  ].join("\n");
}
export const logText = () => `${logHeader()}\n${lines.join("\n")}`;

/** The panel (only when the log is on): the log itself in a box, Download, Share, Copy, Clear. */
export function TypingLogPanel() {
  const [on] = useState(typingLogOn);
  const [, tick] = useState(0);
  const [show, setShow] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  if (!on) return null;
  const flash = (m: string) => {
    setNote(m);
    setTimeout(() => setNote(""), 2500);
  };
  const file = () => new File([logText()], `orion-typing-log-${Date.now()}.txt`, { type: "text/plain" });
  const download = () => {
    const url = URL.createObjectURL(file());
    const a = document.createElement("a");
    a.href = url;
    a.download = `orion-typing-log-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const share = async () => {
    const f = file();
    try {
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: "Orion typing log" });
      else if (navigator.share) await navigator.share({ title: "Orion typing log", text: logText() });
      else return download();
    } catch (e) {
      if ((e as Error).name !== "AbortError") flash("Couldn't share — use Download or the box below");
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(logText());
      flash("Copied ✓");
    } catch {
      setShow(true);
      flash("Copy didn't work — select the text in the box below");
    }
  };
  const btn = "h-11 rounded-md border bg-card px-3 font-medium";
  return (
    <div className="grid gap-2 rounded-lg border border-amber-500/60 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-typing-log>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">Typing log</span>
        <span>{lines.length} lines</span>
        {note && <span role="status">{note}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => setShow((x) => !x)} aria-expanded={show} data-log-show>
          {show ? "Hide log" : "Show log"}
        </button>
        <button type="button" className={btn} onClick={share} data-log-share>
          Share
        </button>
        <button type="button" className={btn} onClick={download} data-log-download>
          Download
        </button>
        <button type="button" className={btn} onClick={copy}>
          Copy
        </button>
        <button type="button" className={btn} onClick={() => { lines.length = 0; tick((n) => n + 1); }}>
          Clear
        </button>
      </div>
      {show && (
        <textarea
          readOnly
          value={logText()}
          onFocus={(e) => e.currentTarget.select()}
          className="h-64 w-full rounded-md border bg-card p-2 font-mono text-[11px] leading-snug text-foreground"
          aria-label="Typing log"
          data-log-text
        />
      )}
    </div>
  );
}
