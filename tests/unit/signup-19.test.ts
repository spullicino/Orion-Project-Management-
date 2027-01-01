import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fieldErrors } from "@/lib/utils";
import { setPasswordSchema, signupSchema } from "@/lib/validation/auth";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const actions = src("src/app/(auth)/actions.ts");
const forms = src("src/components/auth/forms.tsx");
const errs = (r: { success: boolean; error?: { issues: Parameters<typeof fieldErrors>[0] } }) => (r.success ? {} : fieldErrors(r.error!.issues));

describe("Prompt 19 — sign-up", () => {
  it("Repeat password: required, and the mismatch shows even while other fields are wrong", () => {
    expect(errs(signupSchema.safeParse({ firstName: "", email: "x", password: "abc12345", confirmPassword: "" }))).toMatchObject({
      firstName: "Enter your first name",
      confirmPassword: "Repeat your password",
    });
    expect(errs(signupSchema.safeParse({ firstName: "", email: "a@b.co", password: "abc12345", confirmPassword: "nope" }))).toMatchObject({
      confirmPassword: "Passwords do not match",
    });
    expect(signupSchema.safeParse({ firstName: "Scott", email: "a@b.co", password: "abc12345", confirmPassword: "abc12345" }).success).toBe(true);
    expect(errs(setPasswordSchema.safeParse({ password: "abc12345", confirmPassword: "" }))).toMatchObject({ confirmPassword: "Repeat your new password" });
  });
  it("email sending failures get a friendly message without the raw server error", () => {
    expect(actions).toMatch(/if \(isEmailSendFailure\(error\)\) return \{ error: EMAIL_FAILED \}/);
    expect(actions).not.toMatch(/\(Details: \$\{error\.message\}\)`,\s*\};\s*\}\s*if \(\/database/);
    expect(actions).toMatch(/Your details are still here/);
  });
  it("an address that already has an account gets Sign in / Reset password, not 'check your email'", () => {
    expect(actions).toMatch(/data\.user && \(data\.user\.identities\?\.length \?\? 0\) === 0\) return \{ existingAccount: email \}/);
    expect(forms).toMatch(/data-existing-account/);
    expect(forms).toMatch(/\/login\$\{q\}/);
    expect(forms).toMatch(/\/forgot-password\$\{q\}/);
  });
  it("the form keeps what was typed (controlled fields) and hides old errors on edit", () => {
    for (const f of ["firstName", "lastName", "email", "password", "confirmPassword"]) expect(forms).toContain(`value={values.${f}} onChange={change("${f}")}`);
    expect(forms).toMatch(/const err = \(f: SignupField\) => \(fresh\.has\(f\) \? undefined : state\.fieldErrors\?\.\[f\]\)/);
    expect(forms).toMatch(/\{!stale && <FormMessages state=\{state\} \/>\}/);
  });
  it("resend: real errors shown (rate limit, sending), same answer otherwise, 60 s wait", () => {
    expect(actions).toMatch(/over_email_send_rate_limit" \|\| error\.status === 429/);
    expect(actions).toMatch(/Same answer whether or not the account exists/);
    expect(forms).toMatch(/RESEND_WAIT = 60/);
    expect(forms).toMatch(/Send again in \$\{left\}s/);
  });
  it("success screen: check your email, then administrator approval", () => {
    const page = src("src/app/(auth)/check-email/page.tsx");
    expect(page).toMatch(/Confirm your email/);
    expect(page).toMatch(/An administrator approves new accounts/);
    expect(page).toMatch(/<ResendConfirmationForm email=\{email\} \/>/);
    expect(page).toMatch(/emailSchema\.safeParse/); // only a real email is shown back
  });
  it("approval rules unchanged: pending users still stop at /pending", () => {
    expect(src("src/lib/auth/session.ts")).toMatch(/if \(state\.profile\.status !== "active"\) redirect\("\/pending"\)/);
  });
  it("SubmitButton stays disabled while sending even when a disabled prop is passed", () => {
    expect(src("src/components/ui/submit-button.tsx")).toMatch(/\{\.\.\.props\} disabled=\{pending \|\| props\.disabled\}/);
  });
  it("What's new and Help", () => {
    expect(WHATS_NEW.some((e) => e.id === "2027-01-26-signup-fixes")).toBe(true);
    expect(src("src/lib/help.ts")).toMatch(/Send the confirmation email again/);
  });
});
