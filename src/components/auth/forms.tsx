"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import {
  type FormState,
  requestPasswordReset,
  resendConfirmation,
  setNewPassword,
  signInWithPassword,
  signUp,
} from "@/app/(auth)/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { SubmitButton } from "@/components/ui/submit-button";

const initial: FormState = {};

function FormMessages({ state }: { state: FormState }) {
  if (state.error)
    return (
      <Alert variant="destructive" aria-live="assertive">
        <AlertDescription>{state.error}</AlertDescription>
      </Alert>
    );
  if (state.message)
    return (
      <Alert variant="success" aria-live="polite">
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    );
  return null;
}

const REMEMBERED_EMAIL = "orion:remembered-email";

export function LoginForm({ next, defaultEmail }: { next?: string; defaultEmail?: string }) {
  const [state, action] = useActionState(signInWithPassword, initial);
  const [email, setEmail] = useState(defaultEmail ?? "");
  const [remember, setRemember] = useState(true);

  // Fill in the email address remembered on this device.
  useEffect(() => {
    try {
      if (defaultEmail) return; // came from "Sign in" on the sign-up page
      const saved = localStorage.getItem(REMEMBERED_EMAIL);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device
      if (saved) setEmail(saved);
    } catch {
      // storage unavailable
    }
  }, [defaultEmail]);

  return (
    <>
      <form
        action={action}
        className="grid gap-4"
        noValidate
        onSubmit={() => {
          try {
            if (remember && email.trim()) localStorage.setItem(REMEMBERED_EMAIL, email.trim());
            else localStorage.removeItem(REMEMBERED_EMAIL);
          } catch {
            // storage unavailable
          }
        }}
      >
        <FormMessages state={state} />
        <input type="hidden" name="next" value={next ?? "/home"} />
        <FormField id="email" label="Email" error={state.fieldErrors?.email}>
          <Input name="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        <FormField id="password" label="Password" error={state.fieldErrors?.password}>
          <PasswordInput name="password" autoComplete="current-password" required />
        </FormField>
        <div className="-mt-1 flex flex-wrap items-center justify-between gap-2">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              name="remember"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="size-5 accent-[var(--primary)]"
            />
            Keep me signed in on this device
          </label>
          <Link href="/forgot-password" className="text-sm font-medium text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <SubmitButton size="lg" pendingText="Signing in…">
          Sign in
        </SubmitButton>
      </form>
      {state.needsConfirmation && <ResendConfirmationForm email={state.needsConfirmation} />}
    </>
  );
}

type SignupField = "firstName" | "lastName" | "email" | "password" | "confirmPassword";

/**
 * Sign-up. Everything typed stays in the form if the server says no (the passwords only ever live in
 * this page — they're never sent back). Editing a field hides its old error; an existing account gets
 * a clear next step instead of "check your email".
 */
export function SignupForm() {
  const [state, action] = useActionState(signUp, initial);
  const [values, setValues] = useState<Record<SignupField, string>>({ firstName: "", lastName: "", email: "", password: "", confirmPassword: "" });
  // Fields changed since the last answer from the server: their old errors are hidden.
  const [edited, setEdited] = useState<{ for: FormState; fields: Set<string> }>({ for: initial, fields: new Set() });
  const fresh = edited.for === state ? edited.fields : new Set<string>();
  const change = (f: SignupField) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setValues((x) => ({ ...x, [f]: v }));
    setEdited({ for: state, fields: new Set([...fresh, f]) });
  };
  const err = (f: SignupField) => (fresh.has(f) ? undefined : state.fieldErrors?.[f]);
  const stale = fresh.size > 0;
  const existing = !stale || values.email.trim().toLowerCase() === state.existingAccount?.toLowerCase() ? state.existingAccount : undefined;
  const q = existing ? `?email=${encodeURIComponent(existing)}` : "";

  return (
    <form action={action} className="grid gap-4" noValidate data-signup-form>
      {!stale && <FormMessages state={state} />}
      {existing && (
        <Alert aria-live="assertive" data-existing-account>
          <AlertDescription className="grid gap-2">
            <span>
              There&apos;s already an account for <strong className="break-all">{existing}</strong>. Sign in instead — or reset your
              password if you&apos;ve forgotten it. If you never confirmed your email, signing in lets you send the link again.
            </span>
            <span className="flex flex-wrap gap-x-4">
              <Link href={`/login${q}`} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
                Sign in
              </Link>
              <Link href={`/forgot-password${q}`} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
                Reset password
              </Link>
            </span>
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="firstName" label="First name" error={err("firstName")}>
          <Input name="firstName" autoComplete="given-name" required value={values.firstName} onChange={change("firstName")} />
        </FormField>
        <FormField id="lastName" label="Surname (optional)" error={err("lastName")}>
          <Input name="lastName" autoComplete="family-name" value={values.lastName} onChange={change("lastName")} />
        </FormField>
      </div>
      <FormField id="email" label="Email" error={err("email")}>
        <Input name="email" type="email" autoComplete="email" inputMode="email" required value={values.email} onChange={change("email")} />
      </FormField>
      <FormField id="password" label="Password" error={err("password")} hint="At least 8 characters, with a letter and a number.">
        <PasswordInput name="password" autoComplete="new-password" required value={values.password} onChange={change("password")} />
      </FormField>
      <FormField id="confirmPassword" label="Repeat password" error={err("confirmPassword")}>
        <PasswordInput name="confirmPassword" autoComplete="new-password" required value={values.confirmPassword} onChange={change("confirmPassword")} />
      </FormField>
      <SubmitButton size="lg" pendingText="Creating account…">
        Create account
      </SubmitButton>
    </form>
  );
}

const RESEND_WAIT = 60; // seconds — Supabase allows one confirmation email a minute

export function ResendConfirmationForm({ email }: { email: string }) {
  const [state, action] = useActionState(resendConfirmation, initial);
  const [sentFor, setSentFor] = useState<FormState | null>(null);
  const [left, setLeft] = useState(0);
  // Start the countdown each time a new answer arrives.
  if (state !== initial && sentFor !== state) {
    setSentFor(state);
    setLeft(RESEND_WAIT);
  }
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <form action={action} className="grid gap-3" data-resend-form>
      <input type="hidden" name="email" value={email} />
      <FormMessages state={state} />
      <SubmitButton variant="outline" pendingText="Sending…" disabled={left > 0}>
        {left > 0 ? `Send again in ${left}s` : "Send the confirmation email again"}
      </SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm({ email = "" }: { email?: string }) {
  const [state, action] = useActionState(requestPasswordReset, initial);
  const [value, setValue] = useState(email);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormMessages state={state} />
      <FormField id="email" label="Email" error={state.fieldErrors?.email}>
        <Input name="email" type="email" autoComplete="email" inputMode="email" required value={value} onChange={(e) => setValue(e.target.value)} />
      </FormField>
      <SubmitButton size="lg" pendingText="Sending…">
        Email me a reset link
      </SubmitButton>
    </form>
  );
}

export function SetPasswordForm() {
  const [state, action] = useActionState(setNewPassword, initial);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormMessages state={state} />
      <FormField
        id="password"
        label="New password"
        error={state.fieldErrors?.password}
        hint="At least 8 characters, with a letter and a number."
      >
        <PasswordInput name="password" autoComplete="new-password" required />
      </FormField>
      <FormField id="confirmPassword" label="Repeat new password" error={state.fieldErrors?.confirmPassword}>
        <PasswordInput name="confirmPassword" autoComplete="new-password" required />
      </FormField>
      <SubmitButton size="lg" pendingText="Saving…">
        Save password
      </SubmitButton>
    </form>
  );
}
