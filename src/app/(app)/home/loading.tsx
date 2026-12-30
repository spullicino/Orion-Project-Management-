import { LoadingArea, Skeleton } from "@/components/ui/skeleton";

/** One Today section while it loads: heading, then a card the height the real one usually has. */
function Block({ card, className }: { card: string; className?: string }) {
  return (
    <div className={className} data-skeleton="section">
      <Skeleton className="mb-2 h-8 w-40" />
      <Skeleton className={`w-full rounded-xl ${card}`} />
    </div>
  );
}

/**
 * Today while it loads, shaped like My day (most people's Today): punch, up next, today's list,
 * then two short cards — measured from the real page on a phone and a computer, so it doesn't jump.
 */
export default function TodayLoading() {
  return (
    <LoadingArea label="Loading Today">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3" data-skeleton="header">
        <div className="min-w-0">
          <Skeleton className="mb-2 h-9 w-64 max-w-full" />
          <Skeleton className="h-6 w-56 max-w-full" />
        </div>
        <Skeleton className="h-11 w-36" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Block card="h-[206px] lg:h-[190px]" />
        <Block card="h-[256px] lg:h-[190px]" />
        <Block card="h-[260px]" className="lg:col-span-2" />
        <Block card="h-[123px]" />
        <Block card="h-[138px] lg:h-[123px]" />
      </div>
    </LoadingArea>
  );
}
