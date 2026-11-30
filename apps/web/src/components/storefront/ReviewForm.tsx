"use client";

import { REVIEW_BODY_MAX_LENGTH, reviewEligibilitySchema, reviewInputSchema, type ReviewEligibility } from "@commercehub/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { TextAreaField } from "../ui/FormFields";
import styles from "./Reviews.module.css";

interface ReviewFormProps {
  slug: string;
  productName: string;
}

type State = { kind: "loading" } | { kind: "signed-out" } | { kind: "unavailable" } | { kind: "ready"; eligibility: ReviewEligibility };

const RATING_LABELS = ["1 star: poor", "2 stars: fair", "3 stars: good", "4 stars: very good", "5 stars: excellent"];

/**
 * Lets a customer who has received the product write, change or remove their review.
 * The server decides who qualifies; this component only reflects its answer.
 */
export function ReviewForm({ slug, productName }: ReviewFormProps) {
  const router = useRouter();
  const path = `/products/${slug}/reviews/mine`;
  const [state, setState] = useState<State>({ kind: "loading" });
  const [rating, setRating] = useState<number | null>(null);
  const [pending, setPending] = useState<"save" | "delete" | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest(path, { schema: reviewEligibilitySchema })
      .then((eligibility) => {
        if (cancelled) return;
        setState({ kind: "ready", eligibility });
        setRating(eligibility.review?.rating ?? null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const signedOut = error instanceof ApiRequestError && error.code === "UNAUTHENTICATED";
        setState({ kind: signedOut ? "signed-out" : "unavailable" });
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (state.kind === "loading" || state.kind === "unavailable") return null;

  if (state.kind === "signed-out") {
    return (
      <p className={styles.gate}>
        Bought this? <Link href={`/sign-in?next=${encodeURIComponent(`/products/${slug}#reviews`)}`}>Sign in</Link> to write a review.
      </p>
    );
  }

  const { eligibility } = state;
  if (eligibility.status === "not_purchased") {
    return <p className={styles.gate}>Reviews are written by customers who have received this product.</p>;
  }

  const existing = eligibility.review;

  function applied(next: ReviewEligibility, message: string) {
    setState({ kind: "ready", eligibility: next });
    setRating(next.review?.rating ?? null);
    setNotice(message);
    setPending(null);
    router.refresh(); // reload the list and average from the server
  }

  function failed(error: unknown) {
    setPending(null);
    if (error instanceof ApiRequestError) {
      setFieldErrors(error.fieldErrors());
      setFormError(error.issues.length > 0 ? null : error.message);
    } else {
      setFormError("Something went wrong. Please try again.");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const body = String(new FormData(event.currentTarget).get("body") ?? "");
    const parsed = reviewInputSchema.safeParse({ rating: rating ?? undefined, body });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
      setFieldErrors(errors);
      return;
    }

    setPending("save");
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    try {
      const next = await apiRequest(path, { method: "PUT", body: parsed.data, schema: reviewEligibilitySchema });
      applied(next, existing ? "Your review was updated." : "Thank you. Your review was posted.");
    } catch (error) {
      failed(error);
    }
  }

  async function handleDelete() {
    if (pending) return;
    setPending("delete");
    setFormError(null);
    setNotice(null);
    try {
      applied(await apiRequest(path, { method: "DELETE", schema: reviewEligibilitySchema }), "Your review was removed.");
    } catch (error) {
      failed(error);
    }
  }

  return (
    // Keyed so the text field shows the saved review after an update or removal.
    <form key={existing ? "edit" : "new"} onSubmit={handleSubmit} noValidate className={styles.form}>
      <h3 className={styles.formTitle}>{existing ? "Your review" : `Review ${productName}`}</h3>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {formError ? <Alert tone="danger">{formError}</Alert> : null}

      <fieldset className={styles.ratingField} aria-describedby={fieldErrors.rating ? "rating-error" : undefined}>
        <legend className={styles.legend}>Your rating</legend>
        <div className={styles.ratingOptions}>
          {RATING_LABELS.map((label, index) => {
            const value = index + 1;
            return (
              <label key={value} className={styles.ratingOption}>
                <input
                  type="radio"
                  name="rating"
                  value={value}
                  checked={rating === value}
                  onChange={() => setRating(value)}
                  className={styles.ratingInput}
                />
                <span className={styles.ratingLabel}>
                  <span aria-hidden="true">{value} ★</span>
                  <span className="visually-hidden">{label}</span>
                </span>
              </label>
            );
          })}
        </div>
        {fieldErrors.rating ? (
          <p id="rating-error" className={styles.error}>
            {fieldErrors.rating}
          </p>
        ) : null}
      </fieldset>

      <TextAreaField
        label="Your review"
        name="body"
        rows={4}
        maxLength={REVIEW_BODY_MAX_LENGTH}
        defaultValue={existing?.body ?? ""}
        hint="Optional. Your first name and last initial are shown with it."
        error={fieldErrors.body}
      />

      <div className={styles.formActions}>
        <Button type="submit" pending={pending === "save"} disabled={pending !== null}>
          {existing ? "Update review" : "Post review"}
        </Button>
        {existing ? (
          <Button variant="text" onClick={handleDelete} pending={pending === "delete"} disabled={pending !== null}>
            Delete review
          </Button>
        ) : null}
      </div>
    </form>
  );
}
