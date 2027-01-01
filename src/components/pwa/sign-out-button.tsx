"use client";

import { LogOut } from "lucide-react";
import { useSyncOptional } from "@/components/diary/outbox-provider";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { clearOfflineData } from "./sw-register";
import { forgetTemplates } from "@/lib/templates/client";

/**
 * Signs out and removes this person's saved (offline) pages from the device first. Anything not yet
 * sent stays on the phone (it's only ever sent for this person) — but say so before signing out.
 */
export function SignOutButton({ className, variant = "outline", withIcon = true }: { className?: string; variant?: ButtonProps["variant"]; withIcon?: boolean }) {
  const sync = useSyncOptional();
  const { confirm, dialog } = useConfirm();
  return (
    <>
    <form
      action="/auth/signout"
      method="post"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const waiting = sync?.summary.total ?? 0;
        if (
          waiting &&
          !(await confirm(`${waiting} ${waiting === 1 ? "thing hasn't" : "things haven't"} been sent yet`, {
            body: "They stay on this device and send the next time you sign in here. To send them now, cancel and open Sync Centre.",
            confirmLabel: "Sign out anyway",
            cancelLabel: "Stay signed in",
          }))
        )
          return;
        await clearOfflineData();
        // Their templates (personal ones are private) don't stay on a shared device.
        forgetTemplates();
        form.submit();
      }}
    >
      <Button type="submit" variant={variant} className={className ?? "w-full"}>
        {withIcon && <LogOut aria-hidden />}
        Sign out
      </Button>
    </form>
    {dialog}
    </>
  );
}
