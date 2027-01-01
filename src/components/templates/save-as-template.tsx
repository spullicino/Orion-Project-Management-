"use client";

import { LayoutTemplate, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { templateFromRecord } from "@/app/(app)/templates/actions";
import { TemplateEditor, type EditorStart } from "@/components/templates/template-editor";
import { Button } from "@/components/ui/button";
import type { TemplateKind } from "@/lib/templates/model";

/**
 * "Save as template" from a record (Prompt 21). What would be kept is worked out on the server with the
 * person's own access, then shown in the template editor to check and change before saving. Customers,
 * sites, projects, real dates, photos, files, comments, signatures and conversations are never copied.
 */
export function useSaveAsTemplate() {
  const [start, setStart] = useState<EditorStart | null>(null);
  const [loading, setLoading] = useState(false);
  const open = async (kind: TemplateKind, recordId: string) => {
    if (loading) return;
    setLoading(true);
    const res = await templateFromRecord(kind, recordId).catch(() => ({ ok: false as const, error: "Couldn't reach the server — check your signal." }));
    setLoading(false);
    if (!res.ok) return void toast.error(res.error);
    setStart({ kind, name: res.data!.name, body: res.data!.body, scope: "personal", fromRecord: recordId });
  };
  const element = start ? <TemplateEditor start={start} onClose={() => setStart(null)} onSaved={() => toast.message("Find it in Templates, and in “Use template” when creating.")} /> : null;
  return { open, loading, element };
}

export function SaveAsTemplateButton({ kind, recordId, className, label = "Save as template" }: { kind: TemplateKind; recordId: string; className?: string; label?: string }) {
  const s = useSaveAsTemplate();
  return (
    <>
      <Button type="button" variant="outline" className={className ?? "h-11"} disabled={s.loading} onClick={() => void s.open(kind, recordId)} data-save-as-template={kind}>
        {s.loading ? <Loader2 className="animate-spin" aria-hidden /> : <LayoutTemplate aria-hidden />} {label}
      </Button>
      {s.element}
    </>
  );
}
