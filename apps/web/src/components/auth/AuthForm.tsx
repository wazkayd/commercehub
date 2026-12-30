"use client";

import {
  PASSWORD_MIN_LENGTH,
  authResponseSchema,
  loginRequestSchema,
  registerRequestSchema,
} from "@commercehub/contracts";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { AUTH_CHANGED_EVENT } from "../cart/CartProvider";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";
import styles from "./AuthForm.module.css";

interface AuthFormProps {
  mode: "sign-in" | "register";
}

const COPY = {
  "sign-in": {
    title: "Sign in",
    submit: "Sign in",
    endpoint: "/auth/login",
    schema: loginRequestSchema,
    switchPrompt: "New to CommerceHub?",
    switchLabel: "Create an account",
    switchHref: "/register",
  },
  register: {
    title: "Create your account",
    submit: "Create account",
    endpoint: "/auth/register",
    schema: registerRequestSchema,
    switchPrompt: "Already have an account?",
    switchLabel: "Sign in",
    switchHref: "/sign-in",
  },
} as const;

export function AuthForm({ mode }: AuthFormProps) {
  const copy = COPY[mode];
  const router = useRouter();
  const next = useSearchParams().get("next");

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return; // guards against a double submit before the button disables

    const values = Object.fromEntries(new FormData(event.currentTarget));

    // Same schema the API enforces: instant feedback here, authoritative check there.
    const parsed = copy.schema.safeParse(values);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
      setFieldErrors(errors);
      setFormError(null);
      return;
    }

    setPending(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const { user } = await apiRequest(copy.endpoint, {
        method: "POST",
        body: parsed.data,
        schema: authResponseSchema,
      });
      // The visitor's cart is now their account's cart (with anything they had added merged in).
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
      const fallback = user.role === "CUSTOMER" ? "/account" : "/admin";
      router.replace(safeRedirectPath(next, fallback));
      router.refresh();
      // Stay in the pending state: the page is about to change.
    } catch (error) {
      setPending(false);
      if (error instanceof ApiRequestError) {
        setFieldErrors(error.fieldErrors());
        // A field-level message already explains a validation or duplicate-email failure.
        setFormError(error.issues.length > 0 ? null : error.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    }
  }

  const switchHref = next ? `${copy.switchHref}?next=${encodeURIComponent(next)}` : copy.switchHref;

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>{copy.title}</h1>

      <form onSubmit={handleSubmit} noValidate className={styles.form}>
        {formError ? <Alert tone="danger">{formError}</Alert> : null}

        {mode === "register" ? (
          <TextField label="Full name" name="name" autoComplete="name" required error={fieldErrors.name} />
        ) : null}
        <TextField
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          error={fieldErrors.email}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          hint={mode === "register" ? `At least ${PASSWORD_MIN_LENGTH} characters.` : undefined}
          required
          error={fieldErrors.password}
        />

        <Button type="submit" pending={pending} fullWidth>
          {copy.submit}
        </Button>
      </form>

      <p className={styles.switch}>
        {copy.switchPrompt}{" "}
        <Link href={switchHref} className={styles.link}>
          {copy.switchLabel}
        </Link>
      </p>
    </div>
  );
}
