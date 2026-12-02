"use client";

import { appliedDiscountSchema, describeDiscount, formatMoney, type AppliedDiscount } from "@commercehub/contracts";
import { useId, useState, type KeyboardEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { Button } from "../ui/Button";
import styles from "./DiscountField.module.css";

interface DiscountFieldProps {
  currency: string;
  applied: AppliedDiscount | null;
  onChange: (applied: AppliedDiscount | null) => void;
  /** A refusal from placing the order, e.g. the code ran out a moment ago. */
  error?: string;
}

/**
 * Lets the customer try a discount code before paying. The server works out what the code
 * takes off this cart; the amount shown is confirmed again when the order is placed.
 * It sits inside the checkout form, so "Apply" is a plain button, never a submit.
 */
export function DiscountField({ currency, applied, onChange, error }: DiscountFieldProps) {
  const id = useId();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shownError = problem ?? error ?? null;

  async function apply() {
    if (pending || !code.trim()) {
      if (!code.trim()) setProblem("Enter a code");
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      onChange(await apiRequest("/checkout/discount", { method: "POST", body: { code }, schema: appliedDiscountSchema }));
      setCode("");
    } catch (caught) {
      onChange(null);
      setProblem(
        caught instanceof ApiRequestError ? (caught.fieldErrors().discountCode ?? caught.fieldErrors().code ?? caught.message) : "Could not check that code. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  // Enter in this box applies the code; it must not submit the whole checkout.
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void apply();
  }

  if (applied) {
    return (
      <div className={styles.applied}>
        <p role="status">
          <strong className={styles.code}>{applied.code}</strong> applied:{" "}
          {describeDiscount(applied.type, applied.value, (minor) => formatMoney(minor, currency).replace(/\.00$/, ""))}
        </p>
        <Button variant="text" onClick={() => onChange(null)} aria-label={`Remove discount code ${applied.code}`}>
          Remove
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        Discount code
      </label>
      <div className={styles.row}>
        <input
          id={id}
          className={styles.input}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={onKeyDown}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={32}
          aria-invalid={shownError ? true : undefined}
          aria-describedby={shownError ? `${id}-error` : undefined}
        />
        <Button variant="secondary" onClick={() => void apply()} pending={pending}>
          Apply
        </Button>
      </div>
      {shownError ? (
        <p id={`${id}-error`} role="alert" className={styles.error}>
          {shownError}
        </p>
      ) : null}
    </div>
  );
}
