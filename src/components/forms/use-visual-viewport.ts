"use client";

import { useEffect, useState } from "react";

export type ViewportBox = { height: number; offsetTop: number; keyboard: number };

/**
 * The part of the screen that's really visible. When a phone's keyboard opens, the page itself often
 * keeps its full height (iPhone, and Android by default) and the keyboard just covers the bottom —
 * so a sheet fixed to the bottom would sit under it. `keyboard` is how much is covered.
 */
export function viewportBox(innerHeight: number, vv: { height: number; offsetTop: number } | null | undefined): ViewportBox {
  if (!vv) return { height: innerHeight, offsetTop: 0, keyboard: 0 };
  return { height: vv.height, offsetTop: vv.offsetTop, keyboard: Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) };
}

export function useVisualViewport(enabled = true): ViewportBox | null {
  const [box, setBox] = useState<ViewportBox | null>(null);
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const vv = window.visualViewport;
    const update = () => setBox(viewportBox(window.innerHeight, vv));
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [enabled]);
  return box;
}
