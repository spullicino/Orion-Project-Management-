"use client";

import { Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { loadFeed } from "@/app/(app)/daily-update/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { fullName } from "@/lib/utils";
import type { DailyUpdate, DiaryKind, FeedQuery } from "@/types/diary";
import { DiaryDays } from "./diary-card";

const PAGE = 20;
/** How long the date boxes wait for the wheel to stop before searching (ms). */
const DATE_WAIT = 400;
const KINDS: { value: DiaryKind; label: string }[] = [
  { value: "photos", label: "With photos" },
  { value: "materials", label: "With material requests" },
  { value: "issues", label: "With issues / delays" },
];

/** Paginated, filterable feed of daily updates (project diary, team view). */
export function DiaryFeed({
  initial,
  baseQuery,
  me,
  people = [],
  projects,
  showProject,
  emptyText = "No daily updates yet.",
}: {
  initial: DailyUpdate[];
  baseQuery: FeedQuery;
  me: { id: string; isManager: boolean };
  people?: {
    user_id: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
  }[];
  projects?: { id: string; name: string }[];
  showProject?: boolean;
  emptyText?: string;
}) {
  const [items, setItems] = useState(initial);
  const [hasMore, setHasMore] = useState(initial.length >= PAGE);
  const [filters, setFilters] = useState({
    author: "",
    from: "",
    to: "",
    project: "",
    kind: "" as DiaryKind | "",
  });
  const [pending, start] = useTransition();
  const filtered = Boolean(
    filters.author || filters.from || filters.to || filters.project || filters.kind,
  );

  // New data from the server (after posting, editing or a live update) replaces the first page.
  useEffect(() => {
    if (filtered) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync server props into local state
    setItems(initial);
    setHasMore(initial.length >= PAGE);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the server data changes
  }, [initial]);

  const query = (f = filters): FeedQuery => ({
    ...baseQuery,
    author: f.author || baseQuery.author || null,
    from: f.from || baseQuery.from || null,
    to: f.to || baseQuery.to || null,
    project: f.project || baseQuery.project || null,
    kind: f.kind || null,
    limit: PAGE,
  });

  // Each search is numbered: only the latest one's answer is shown (an iPhone date wheel sends a
  // change for every turn, and an earlier, slower answer must not replace the right one).
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const backwards = !!(filters.from && filters.to && filters.from > filters.to);

  const run = (f: typeof filters) => {
    const n = ++seq.current;
    start(async () => {
      const res = await loadFeed(query(f));
      if (n !== seq.current) return; // a newer search has started
      if (!res.ok) return void toast.error(res.error);
      setItems(res.data ?? []);
      setHasMore((res.data?.length ?? 0) >= PAGE);
    });
  };
  /** Dates wait a moment (the wheel may still be turning); the other filters search straight away. */
  const apply = (f: typeof filters, wait = 0) => {
    setFilters(f);
    if (timer.current) clearTimeout(timer.current);
    if (f.from && f.to && f.from > f.to) {
      seq.current++; // nothing to search: say why instead
      return;
    }
    if (wait) timer.current = setTimeout(() => run(f), wait);
    else run(f);
  };

  const more = () => {
    const last = items[items.length - 1];
    if (!last) return;
    const n = seq.current;
    start(async () => {
      const res = await loadFeed({
        ...query(),
        before: { date: last.work_date, created: last.created_at },
      });
      if (n !== seq.current) return;
      if (!res.ok) return void toast.error(res.error);
      setItems((xs) => [...xs, ...(res.data ?? [])]);
      setHasMore((res.data?.length ?? 0) >= PAGE);
    });
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
        {projects && projects.length > 1 && (
          <div className="lg:w-56">
            <NativeSelect
              aria-label="Filter by project"
              value={filters.project}
              onChange={(e) => apply({ ...filters, project: e.target.value })}
            >
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        {people.length > 0 && (
          <div className="lg:w-52">
            <NativeSelect
              aria-label="Filter by person"
              value={filters.author}
              onChange={(e) => apply({ ...filters, author: e.target.value })}
            >
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p.user_id} value={p.user_id}>
                  {fullName(p)}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <div className="lg:w-56">
          <NativeSelect aria-label="Show" value={filters.kind} onChange={(e) => apply({ ...filters, kind: e.target.value as DiaryKind | "" })} data-diary-kind>
            <option value="">All updates</option>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        {/* From and To share a row on phones. */}
        <div className="grid grid-cols-2 gap-2 sm:contents">
          <label className="grid min-w-0 gap-1 text-xs text-muted-foreground lg:w-44">
            From
            <Input
              type="date"
              placeholder="Any date"
              value={filters.from}
              max={filters.to || undefined}
              aria-invalid={backwards || undefined}
              onChange={(e) => apply({ ...filters, from: e.target.value }, DATE_WAIT)}
              data-diary-from
            />
          </label>
          <label className="grid min-w-0 gap-1 text-xs text-muted-foreground lg:w-44">
            To
            <Input
              type="date"
              placeholder="Any date"
              value={filters.to}
              min={filters.from || undefined}
              aria-invalid={backwards || undefined}
              onChange={(e) => apply({ ...filters, to: e.target.value }, DATE_WAIT)}
              data-diary-to
            />
          </label>
        </div>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => apply({ author: "", from: "", to: "", project: "", kind: "" })}
            className="justify-self-start"
          >
            <X aria-hidden /> Clear
          </Button>
        )}
      </div>

      {backwards ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive" data-diary-backwards>
          “From” is after “To” — choose a From date on or before the To date.
        </p>
      ) : pending && items.length === 0 ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
          {filtered ? "No updates match these filters." : emptyText}
        </p>
      ) : (
        <DiaryDays updates={items} me={me} showProject={showProject} />
      )}

      {hasMore && items.length > 0 && !backwards && (
        <Button
          variant="outline"
          onClick={more}
          disabled={pending}
          className="justify-self-center"
        >
          {pending && <Loader2 className="animate-spin" aria-hidden />} Show
          older updates
        </Button>
      )}
    </div>
  );
}
