import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use 72 characters or fewer")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

const name = (label: string) => z.string().trim().min(1, `Enter your ${label}`).max(80);

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(72),
});

/** Check "Passwords do not match" as soon as both are typed, even while other fields still have errors. */
function bothPasswordsTyped(payload: { value: unknown }) {
  const v = payload.value as { password?: unknown; confirmPassword?: unknown } | null;
  return typeof v?.password === "string" && typeof v?.confirmPassword === "string" && v.confirmPassword.length > 0;
}

export const signupSchema = z
  .object({
    firstName: name("first name"),
    lastName: z.string().trim().max(80).optional().default(""), // surname is optional
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Repeat your password"),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
    when: bothPasswordsTyped,
  });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const setPasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string().min(1, "Repeat your new password") })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
    when: bothPasswordsTyped,
  });

/** Only allow redirects to paths inside this app (prevents open-redirects). */
export function safeNextPath(next: unknown, fallback = "/home") {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
