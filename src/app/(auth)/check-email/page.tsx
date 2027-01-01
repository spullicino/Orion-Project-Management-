import { MailCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { ResendConfirmationForm } from "@/components/auth/forms";
import { emailSchema } from "@/lib/validation/auth";

export const metadata: Metadata = { title: "Check your email" };

const STEPS = [
  ["Confirm your email", "Open the email from Orion Projects and use the link in it. It can take a minute — check your spam folder too."],
  ["Wait for approval", "An administrator approves new accounts. Until then you'll see “Almost there” when you sign in."],
  ["Start using Orion Projects", "Once approved, sign in and you'll go straight to Today."],
] as const;

export default async function CheckEmailPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const email = emailSchema.safeParse((await searchParams).email ?? "").data;
  return (
    <AuthCard
      title="Check your email"
      footer={
        <Link href="/login" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      }
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <MailCheck className="size-12 text-primary" aria-hidden />
        <p className="text-base">
          Your account has been created. We sent a confirmation link to {email ? <strong className="break-all">{email}</strong> : "your email address"}.
        </p>
      </div>
      <ol className="grid gap-3" data-signup-steps>
        {STEPS.map(([title, body], i) => (
          <li key={title} className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
            <span>
              <span className="block font-medium">{title}</span>
              <span className="block text-sm text-muted-foreground">{body}</span>
            </span>
          </li>
        ))}
      </ol>
      {email && (
        <div className="grid gap-2 border-t pt-4">
          <p className="text-sm text-muted-foreground">No email after a few minutes?</p>
          <ResendConfirmationForm email={email} />
        </div>
      )}
      <p className="text-center text-sm text-muted-foreground">
        Wrong address?{" "}
        <Link href="/signup" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
          Sign up again
        </Link>
      </p>
    </AuthCard>
  );
}
