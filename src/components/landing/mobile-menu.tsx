"use client";

import { Menu } from "lucide-react";
import { useEffect, useRef } from "react";

/** Phone menu for the front page: a plain disclosure (works without JavaScript) that closes after a choice. */
export function MobileMenu({ links }: { links: readonly (readonly [string, string])[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => (document.removeEventListener("pointerdown", close), document.removeEventListener("keydown", esc));
  }, []);
  return (
    <details ref={ref} className="relative md:hidden" data-landing-menu>
      <summary className="flex size-11 cursor-pointer list-none items-center justify-center rounded-lg hover:bg-accent [&::-webkit-details-marker]:hidden" aria-label="Menu">
        <Menu className="size-6" aria-hidden />
      </summary>
      <nav aria-label="Page sections" className="absolute right-0 top-12 grid w-52 gap-1 rounded-xl border bg-card p-2 shadow-lg" onClick={() => ref.current && (ref.current.open = false)}>
        {links.map(([label, href]) => (
          <a key={href} href={href} className="flex h-11 items-center rounded-lg px-3 font-medium hover:bg-accent">
            {label}
          </a>
        ))}
      </nav>
    </details>
  );
}
