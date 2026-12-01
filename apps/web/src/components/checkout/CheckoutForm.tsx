"use client";

import {
  DELIVERY_OPTIONS,
  NIGERIAN_STATES,
  authResponseSchema,
  checkoutRequestSchema,
  checkoutResponseSchema,
  computeDiscountMinor,
  deliveryFeeMinor,
  type AppliedDiscount,
  deliveryMethodSchema,
  formatMoney,
  type DeliveryMethod,
} from "@commercehub/contracts";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { DiscountField } from "./DiscountField";
import { useCart } from "../cart/CartProvider";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { SelectField } from "../ui/FormFields";
import { PanelSkeleton, StatePanel } from "../ui/StatePanel";
import { TextField } from "../ui/TextField";
import styles from "./CheckoutForm.module.css";

export function CheckoutForm() {
  const { cart, status, reload } = useCart();
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>("STANDARD");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [discount, setDiscount] = useState<AppliedDiscount | null>(null);
  const [prefill, setPrefill] = useState<{ email: string; name: string } | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  // One key for this visit to the page, created the first time "Pay" is pressed (in the browser,
  // never while the page is pre-rendered). If "Pay" is pressed twice, or the request is retried,
  // the server recognises the key and returns the same order instead of creating another.
  const idempotencyKeyRef = useRef<string | null>(null);

  // Signed-in customers get their name and email filled in. Guests simply get a 401, which is ignored.
  useEffect(() => {
    let cancelled = false;
    apiRequest("/auth/me", { schema: authResponseSchema })
      .then(({ user }) => {
        if (!cancelled) setPrefill({ email: user.email, name: user.name });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (status === "loading" && !cart) return <PanelSkeleton label="Loading checkout" />;

  if (!cart) {
    return (
      <StatePanel title="We could not load your cart" actions={<Button variant="secondary" onClick={() => void reload()}>Try again</Button>}>
        Check your connection and try again. Nothing has been charged.
      </StatePanel>
    );
  }
  if (cart.items.length === 0) {
    return (
      <StatePanel title="Your cart is empty" actions={<Link href="/shop">Browse products</Link>}>
        Add something to your cart before checking out.
      </StatePanel>
    );
  }
  if (cart.needsReview) {
    return (
      <StatePanel title="Your cart needs a quick review" actions={<Link href="/cart">Review your cart</Link>}>
        A price or the availability of an item changed. Confirm the changes in your cart, then return to checkout.
      </StatePanel>
    );
  }

  const { currency, subtotalMinor } = cart;
  const deliveryMinor = deliveryFeeMinor(deliveryMethod, subtotalMinor);
  // The cart may have changed since the code was checked, so the amount is worked out again here
  // with the same rule the server uses. What is actually charged is computed again by the server.
  const discountMinor = discount ? computeDiscountMinor(discount.type, discount.value, subtotalMinor) : 0;
  const totalMinor = subtotalMinor - discountMinor + deliveryMinor;

  function showErrors(errors: Record<string, string>, message: string | null) {
    setFieldErrors(errors);
    setFormError(message ?? "Check the highlighted fields and try again.");
    requestAnimationFrame(() => summaryRef.current?.focus());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const values = Object.fromEntries(new FormData(event.currentTarget));
    idempotencyKeyRef.current ??= crypto.randomUUID();
    const parsed = checkoutRequestSchema.safeParse({
      ...values,
      idempotencyKey: idempotencyKeyRef.current,
      deliveryMethod,
      discountCode: discount?.code ?? null,
    });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
      showErrors(errors, null);
      return;
    }

    setPending(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const response = await apiRequest("/checkout", { method: "POST", body: parsed.data, schema: checkoutResponseSchema });
      // Leave for the payment page. The button stays busy so it cannot be pressed again meanwhile.
      window.location.assign(response.paymentUrl);
    } catch (error) {
      setPending(false);
      if (error instanceof ApiRequestError) {
        showErrors(error.fieldErrors(), error.issues.length > 0 ? null : error.message);
        // The code stopped being usable between checking it and paying: take it off the total.
        if (error.fieldErrors().discountCode) setDiscount(null);
        // A conflict means the cart no longer matches the catalogue; show its real state.
        if (error.code === "CONFLICT") void reload();
      } else {
        showErrors({}, "Something went wrong. You have not been charged. Please try again.");
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className={styles.layout}>
      <div className={styles.main}>
        <div ref={summaryRef} tabIndex={-1}>
          {formError ? <Alert tone="danger">{formError}</Alert> : null}
        </div>

        <section className={styles.card} aria-labelledby="contact-title">
          <h2 id="contact-title" className={styles.cardTitle}>
            <span className={styles.step}>1</span> Contact
          </h2>
          {/* Keyed so the prefilled values appear once the signed-in customer's details arrive. */}
          <div className={styles.grid} key={prefill ? "prefilled" : "blank"}>
            <TextField
              label="Email address"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              defaultValue={prefill?.email ?? ""}
              hint="Used for your order and payment record."
              required
              error={fieldErrors.email}
            />
            <TextField
              label="Phone number"
              name="phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="+234 801 234 5678"
              hint="For the courier, if they need to reach you."
              required
              error={fieldErrors.phone}
            />
          </div>
        </section>

        <section className={styles.card} aria-labelledby="address-title">
          <h2 id="address-title" className={styles.cardTitle}>
            <span className={styles.step}>2</span> Delivery address
          </h2>
          <div className={styles.stack} key={prefill ? "prefilled" : "blank"}>
            <TextField label="Full name" name="fullName" autoComplete="name" defaultValue={prefill?.name ?? ""} required error={fieldErrors.fullName} />
            <TextField label="Street address" name="addressLine1" autoComplete="address-line1" required error={fieldErrors.addressLine1} />
            <TextField
              label="Apartment, suite or landmark"
              name="addressLine2"
              autoComplete="address-line2"
              hint="Optional."
              error={fieldErrors.addressLine2}
            />
            <div className={styles.grid}>
              <TextField label="City" name="city" autoComplete="address-level2" required error={fieldErrors.city} />
              <SelectField label="State" name="state" autoComplete="address-level1" defaultValue="" required error={fieldErrors.state}>
                <option value="" disabled>
                  Choose a state
                </option>
                {NIGERIAN_STATES.map((state) => (
                  <option key={state} value={state}>
                    {state}
                  </option>
                ))}
              </SelectField>
            </div>
          </div>
        </section>

        <section className={styles.card} aria-labelledby="delivery-title">
          <fieldset className={styles.fieldset}>
            <legend id="delivery-title" className={styles.cardTitle}>
              <span className={styles.step}>3</span> Delivery method
            </legend>
            <div className={styles.stack}>
              {deliveryMethodSchema.options.map((method) => {
                const option = DELIVERY_OPTIONS[method];
                const fee = deliveryFeeMinor(method, subtotalMinor);
                return (
                  <label key={method} className={styles.method}>
                    <input
                      type="radio"
                      name="deliveryMethodChoice"
                      value={method}
                      checked={deliveryMethod === method}
                      onChange={() => setDeliveryMethod(method)}
                      className={styles.radio}
                    />
                    <span className={styles.methodText}>
                      <span className={styles.methodName}>{option.label}</span>
                      <span className={styles.muted}>{option.estimate}</span>
                    </span>
                    <span className={styles.methodFee}>{fee === 0 ? "Free" : formatMoney(fee, currency)}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </section>
      </div>

      <section className={styles.summary} aria-labelledby="review-title">
        <h2 id="review-title" className={styles.cardTitle}>
          <span className={styles.step}>4</span> Review and pay
        </h2>
        <ul className={styles.items}>
          {cart.items.map((line) => (
            <li key={line.id} className={styles.item}>
              <span>
                {line.quantity} × {line.productName}
                {line.optionValue ? <span className={styles.muted}> ({line.optionValue})</span> : null}
              </span>
              <span className={styles.amount}>{formatMoney(line.lineTotalMinor, currency)}</span>
            </li>
          ))}
        </ul>
        <DiscountField currency={currency} applied={discount} onChange={setDiscount} error={fieldErrors.discountCode} />
        <dl className={styles.totals}>
          <div className={styles.row}>
            <dt>Subtotal</dt>
            <dd>{formatMoney(subtotalMinor, currency)}</dd>
          </div>
          {discount && discountMinor > 0 ? (
            <div className={styles.row}>
              <dt>Discount ({discount.code})</dt>
              <dd>−{formatMoney(discountMinor, currency)}</dd>
            </div>
          ) : null}
          <div className={styles.row}>
            <dt>Delivery</dt>
            <dd>{deliveryMinor === 0 ? "Free" : formatMoney(deliveryMinor, currency)}</dd>
          </div>
          <div className={`${styles.row} ${styles.total}`}>
            <dt>Total</dt>
            {/* Announced when the delivery choice changes the total. */}
            <dd aria-live="polite">{formatMoney(totalMinor, currency)}</dd>
          </div>
        </dl>
        <Button type="submit" pending={pending} fullWidth>
          Pay {formatMoney(totalMinor, currency)}
        </Button>
        <p className={styles.note}>
          You will be taken to a secure payment page. This is a demonstration store: payments run in test mode and no
          real money is taken.
        </p>
        <Link href="/cart" className={styles.back}>
          Back to cart
        </Link>
      </section>
    </form>
  );
}
