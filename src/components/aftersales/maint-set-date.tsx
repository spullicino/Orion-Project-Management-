"use client";

import { CalendarPlus, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { setPlanDate } from "@/app/(app)/aftersales/maintenance-actions";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent } from "@/components/ui/dialog";

/** "Set date" for a plan saved without one — once the client confirms the date. */
export function SetDateButton({ planId, title, today, size = "sm", className }: { planId: string; title: string; today: string; size?: "sm" | "default"; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!date) return void toast.error("Choose a date");
    setBusy(true);
    const res = await setPlanDate(planId, date);
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success("Date set");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button type="button" size={size} variant="outline" className={className} onClick={() => setOpen(true)}>
        <CalendarPlus aria-hidden /> Set date
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Set the date" description={<span className="break-words">{title} — the date the client confirmed. Reminders and the calendar start from it.</span>}>
          <DateInput aria-label="Date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy || !date}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save date
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
