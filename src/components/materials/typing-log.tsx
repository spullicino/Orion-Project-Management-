"use client";

/**
 * TEMPORARY (Prompt 10E) — a typing log for the material item boxes, to see exactly what an iPhone
 * keyboard sends when a space goes missing. Off unless the page is opened with ?typinglog=1 (it
 * stays on in that tab until ?typinglog=0). Nothing is sent anywhere: the log stays on the phone and
 * the person copies it from the panel. Remove once the cause is confirmed.
 */
import { useEffect, useState, type RefObject } from "react";

const FLAG = "orion:typinglog";
const lines: string[] = [];
if (typeof window !== "undefined") (window as unknown as { __orionTypingLog: string[] }).__orionTypingLog = lines;
const listeners = new Set<() => void>();
const push = (s: string) => {
  lines.push(`${(performance.now() / 1000).toFixed(3)} ${s}`);
  if (lines.length > 2000) lines.splice(0, lines.length - 2000);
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
      on("keyup", (e) => `key=${JSON.stringify((e as KeyboardEvent).key)}`),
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
    const mo = new MutationObserver((ms) => ms.forEach((m) => m.attributeName !== "value" && push(`${label} attr ${m.attributeName}=${JSON.stringify(el.getAttribute(m.attributeName!))}`)));
    mo.observe(el, { attributes: true });
    let lastSel = "";
    const onSel = () => {
      if (document.activeElement !== el || sel() === lastSel) return;
      lastSel = sel();
      push(`${label} selection ${lastSel}`);
    };
    document.addEventListener("selectionchange", onSel);
    const onScroll = (e: Event) => document.activeElement === el && push(`scroll ${(e.target as HTMLElement).dataset?.formBody !== undefined ? "form" : (e.target as HTMLElement).nodeName ?? "page"}`);
    document.addEventListener("scroll", onScroll, true);
    const vv = window.visualViewport;
    const onVv = () => document.activeElement === el && push(`viewport ${Math.round(vv!.height)}@${Math.round(vv!.offsetTop)}`);
    vv?.addEventListener("resize", onVv);
    push(`${label} log on · build ${process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"} · ${navigator.userAgent}`);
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
export function logSearch(label: string, text: string, found: string[]) {
  if (typingLogOn()) push(`${label} search ${JSON.stringify(text)} → ${found.length} ${JSON.stringify(found.slice(0, 3))}`);
}

/** The panel (only when the log is on): how many lines, Copy, Clear, Turn off. */
export function TypingLogPanel() {
  const [on] = useState(typingLogOn);
  const [, tick] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  if (!on) return null;
  const copy = async () => {
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const t = document.createElement("textarea");
      t.value = text;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/60 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-typing-log>
      <span className="font-semibold">Typing log</span>
      <span>{lines.length} lines</span>
      <button type="button" className="h-9 rounded-md border bg-card px-3 font-medium" onClick={copy}>
        {copied ? "Copied ✓" : "Copy log"}
      </button>
      <button type="button" className="h-9 rounded-md border bg-card px-3" onClick={() => { lines.length = 0; tick((n) => n + 1); }}>
        Clear
      </button>
    </div>
  );
}
