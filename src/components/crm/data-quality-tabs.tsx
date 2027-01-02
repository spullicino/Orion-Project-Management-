import Link from "next/link";
import { cn } from "@/lib/utils";

/** To fix · Merges — two tabs in the address (?tab=merges), 44px tall. */
export function DataQualityTabs({ tab, counts }: { tab: "queue" | "merges"; counts: { queue: number; merges: number } }) {
  const tabs = [
    { key: "queue", label: "To fix", href: "/crm/data-quality", n: counts.queue },
    { key: "merges", label: "Merges", href: "/crm/data-quality?tab=merges", n: counts.merges },
  ] as const;
  return (
    <nav aria-label="Data quality" className="flex gap-2 border-b">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={tab === t.key ? "page" : undefined}
          className={cn("-mb-px inline-flex h-11 items-center gap-1.5 border-b-2 px-3 text-sm font-medium", tab === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
        >
          {t.label}
          <span className="rounded-full bg-muted px-2 text-xs">{t.n}</span>
        </Link>
      ))}
    </nav>
  );
}
