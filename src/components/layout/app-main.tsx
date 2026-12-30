"use client";

import { usePathname } from "next/navigation";
import { PAGE_WIDTH_CLASS, pageWidth, type PageWidth } from "@/lib/page-width";
import { cn } from "@/lib/utils";

/** The page area, as wide as the kind of page needs (see lib/page-width.ts). */
export function AppMain({ children, width: forced }: { children: React.ReactNode; /** Development previews only. */ width?: PageWidth }) {
  const path = usePathname();
  const width = forced ?? pageWidth(path);
  return (
    <main
      id="main"
      data-width={width}
      className={cn(
        "mx-auto w-full min-w-0 flex-1 overflow-x-clip px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 md:px-8 md:pb-10 md:pt-8",
        PAGE_WIDTH_CLASS[width],
      )}
    >
      {children}
    </main>
  );
}
