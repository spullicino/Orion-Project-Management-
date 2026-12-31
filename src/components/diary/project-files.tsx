"use client";

import { FileText, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { loadProjectFiles } from "@/app/(app)/daily-update/actions";
import { Button } from "@/components/ui/button";
import { formatDate, fullName } from "@/lib/utils";
import type { ProjectFile } from "@/types/diary";
import { DailyFileRow } from "./diary-files";

const PAGE = 100;

export function ProjectFiles({ projectId, initial, ready }: { projectId: string; initial: ProjectFile[]; ready: boolean }) {
  const [files, setFiles] = useState(initial);
  const [hasMore, setHasMore] = useState(initial.length >= PAGE);
  const [pending, start] = useTransition();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync server props into local state
    setFiles(initial);
    setHasMore(initial.length >= PAGE);
  }, [initial]);

  if (!ready)
    return <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground">Files on daily updates are available after database update 0065.</p>;

  if (!files.length)
    return (
      <div className="grid justify-items-center gap-2 rounded-xl border bg-card p-8 text-center">
        <FileText className="size-8 text-muted-foreground" aria-hidden />
        <p className="font-medium">No files yet</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          PDFs, drawings and documents added to this project&apos;s daily updates show here, newest first — press <span className="font-medium">Add files</span> when posting a{" "}
          <Link href={`/daily-update?project=${projectId}`} className="text-primary hover:underline">
            daily update
          </Link>
          .
        </p>
      </div>
    );

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Files from the project&apos;s daily updates, newest first. Select a file to open it.</p>
      <ul className="grid gap-1.5">
        {files.map((f) => (
          <DailyFileRow
            key={f.id}
            file={f}
            meta={
              <>
                {" · "}
                {f.uploader ? fullName(f.uploader) : "Someone"} ·{" "}
                <Link href={`/projects/${projectId}/diary?date=${f.work_date}#update-${f.daily_update_id}`} className="hover:underline">
                  update of {formatDate(f.work_date)}
                </Link>
              </>
            }
          />
        ))}
      </ul>
      {hasMore && (
        <Button
          variant="outline"
          className="justify-self-center"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await loadProjectFiles(projectId, files[files.length - 1]?.created_at ?? null);
              if (!res.ok) return void toast.error(res.error);
              setFiles((x) => [...x, ...(res.data ?? [])]);
              setHasMore((res.data?.length ?? 0) >= PAGE);
            })
          }
        >
          {pending && <Loader2 className="animate-spin" aria-hidden />} Show more
        </Button>
      )}
    </div>
  );
}
