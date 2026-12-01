"use client";

import {
  DISCOUNT_STATE_LABEL,
  describeDiscount,
  discountListSchema,
  discountResponseSchema,
  formatMoney,
  minorToDecimalString,
  parseMoneyToMinor,
  type Discount,
  type DiscountState,
} from "@commercehub/contracts";
import { useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { DateTime } from "../orders/OrderStatusBadge";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { SelectField } from "../ui/FormFields";
import { TextField } from "../ui/TextField";
import styles from "./panels.module.css";

const STATE_CLASS: Record<DiscountState, string | undefined> = {
  active: styles.badgeGood,
  scheduled: styles.badgeWait,
  expired: styles.badgeOff,
  used_up: styles.badgeOff,
  paused: styles.badgeOff,
};

interface FormState {
  code: string;
  description: string;
  type: "PERCENT" | "FIXED";
  value: string;
  minimum: string;
  starts: string;
  ends: string;
  limit: string;
}

const EMPTY: FormState = { code: "", description: "", type: "PERCENT", value: "", minimum: "", starts: "", ends: "", limit: "" };

/** An instant as the value of a date input, in the store's time zone. */
const toDateInput = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(iso)) : "";

/** A date typed by the merchant means that day in Lagos (UTC+1, no daylight saving): from its start, or to its end. */
const fromDateInput = (date: string, endOfDay: boolean) => (date ? `${date}T${endOfDay ? "23:59:59" : "00:00:00"}+01:00` : null);

function formOf(discount: Discount): FormState {
  return {
    code: discount.code,
    description: discount.description ?? "",
    type: discount.type,
    value: discount.type === "PERCENT" ? String(discount.value) : minorToDecimalString(discount.value),
    minimum: discount.minSubtotalMinor > 0 ? minorToDecimalString(discount.minSubtotalMinor) : "",
    starts: toDateInput(discount.startsAt),
    ends: toDateInput(discount.endsAt),
    limit: discount.usageLimit === null ? "" : String(discount.usageLimit),
  };
}

interface DiscountManagerProps {
  initial: Discount[];
  currency: string;
}

/**
 * Lists the store's discount codes and edits them in place. Every change is sent to the
 * server, and the list is then replaced by what the server returns, so the page never shows
 * a state the server did not confirm.
 */
export function DiscountManager({ initial, currency }: DiscountManagerProps) {
  const [discounts, setDiscounts] = useState(initial);
  const [editing, setEditing] = useState<Discount | "new" | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Discount | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const money = (minor: number) => formatMoney(minor, currency).replace(/\.00$/, "");
  const set = (field: keyof FormState) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function reload() {
    const fresh = await apiRequest("/admin/discounts", { schema: discountListSchema });
    setDiscounts(fresh.items);
  }

  function open(target: Discount | "new") {
    setEditing(target);
    setForm(target === "new" ? EMPTY : formOf(target));
    setErrors({});
    setFormError(null);
    setNotice(null);
  }

  /** Turns what was typed into the request body, or reports what is wrong with it. */
  function build(isActive: boolean): { body: Record<string, unknown> } | { errors: Record<string, string> } {
    const problems: Record<string, string> = {};
    let value = 0;
    if (form.type === "PERCENT") {
      value = Number(form.value);
      if (!/^\d{1,2}$/.test(form.value.trim()) || value < 1) problems.value = "Enter a whole percentage from 1 to 90";
    } else {
      const minor = parseMoneyToMinor(form.value);
      if (minor === null || minor <= 0) problems.value = "Enter an amount, for example 2000";
      else value = minor;
    }
    let minSubtotalMinor = 0;
    if (form.minimum.trim()) {
      const minor = parseMoneyToMinor(form.minimum);
      if (minor === null) problems.minSubtotalMinor = "Enter an amount, or leave this empty";
      else minSubtotalMinor = minor;
    }
    let usageLimit: number | null = null;
    if (form.limit.trim()) {
      if (!/^\d{1,7}$/.test(form.limit.trim()) || Number(form.limit) < 1) problems.usageLimit = "Enter a whole number, or leave this empty";
      else usageLimit = Number(form.limit);
    }
    if (Object.keys(problems).length > 0) return { errors: problems };

    return {
      body: {
        code: form.code,
        description: form.description.trim() || null,
        type: form.type,
        value,
        minSubtotalMinor,
        startsAt: fromDateInput(form.starts, false),
        endsAt: fromDateInput(form.ends, true),
        usageLimit,
        isActive,
      },
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || editing === null) return;
    const built = build(editing === "new" ? true : editing.isActive);
    if ("errors" in built) {
      setErrors(built.errors);
      return;
    }
    setPending(true);
    setErrors({});
    setFormError(null);
    try {
      const { discount } = await apiRequest(editing === "new" ? "/admin/discounts" : `/admin/discounts/${editing.id}`, {
        method: editing === "new" ? "POST" : "PUT",
        body: built.body,
        schema: discountResponseSchema,
      });
      await reload();
      setNotice(editing === "new" ? `Created ${discount.code}.` : `Saved ${discount.code}.`);
      setEditing(null);
    } catch (error) {
      if (error instanceof ApiRequestError && error.issues.length > 0) setErrors(error.fieldErrors());
      else setFormError(error instanceof ApiRequestError ? error.message : "Could not save the discount. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function togglePaused(discount: Discount) {
    setBusyId(discount.id);
    setNotice(null);
    try {
      await apiRequest(`/admin/discounts/${discount.id}`, {
        method: "PUT",
        schema: discountResponseSchema,
        body: {
          code: discount.code,
          description: discount.description,
          type: discount.type,
          value: discount.value,
          minSubtotalMinor: discount.minSubtotalMinor,
          startsAt: discount.startsAt,
          endsAt: discount.endsAt,
          usageLimit: discount.usageLimit,
          isActive: !discount.isActive,
        },
      });
      await reload();
      setNotice(discount.isActive ? `Paused ${discount.code}. Customers can no longer use it.` : `Resumed ${discount.code}.`);
    } catch (error) {
      setNotice(null);
      setFormError(error instanceof ApiRequestError ? error.message : "Could not update the discount. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove() {
    if (!removing) return;
    setPending(true);
    setRemoveError(null);
    try {
      await apiRequest(`/admin/discounts/${removing.id}`, { method: "DELETE" });
      await reload();
      setNotice(`Deleted ${removing.code}.`);
      setRemoving(null);
    } catch (error) {
      setRemoveError(error instanceof ApiRequestError ? error.message : "Could not delete the discount. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.cardHead}>
        <p className={styles.intro}>
          Customers enter a code at checkout. The store checks it again when the order is placed, so a code can never be used past
          its limit or its end date.
        </p>
        {editing === null ? <Button onClick={() => open("new")}>New discount code</Button> : null}
      </div>

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {formError && editing === null ? <Alert tone="danger">{formError}</Alert> : null}

      {editing !== null ? (
        <section className={styles.card} aria-labelledby="discount-form-title">
          <h2 id="discount-form-title" className={styles.cardTitle}>
            {editing === "new" ? "New discount code" : `Edit ${editing.code}`}
          </h2>
          <form onSubmit={submit} className={styles.form} style={{ maxWidth: 640 }} noValidate>
            {formError ? <Alert tone="danger">{formError}</Alert> : null}
            <div className={styles.formGrid}>
              <TextField
                label="Code"
                hint="What customers type, for example WELCOME10"
                value={form.code}
                onChange={set("code")}
                error={errors.code}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                maxLength={32}
                required
              />
              <TextField label="Note (optional)" hint="Only you see this" value={form.description} onChange={set("description")} error={errors.description} maxLength={200} />
              <SelectField label="Type" value={form.type} onChange={set("type")}>
                <option value="PERCENT">Percentage off</option>
                <option value="FIXED">Fixed amount off</option>
              </SelectField>
              <TextField
                label={form.type === "PERCENT" ? "Percentage" : `Amount (${currency})`}
                hint={form.type === "PERCENT" ? "A whole number from 1 to 90" : "Taken off the items, not delivery"}
                value={form.value}
                onChange={set("value")}
                error={errors.value}
                inputMode="decimal"
                required
              />
              <TextField
                label={`Minimum spend (${currency}, optional)`}
                hint="The items must total at least this"
                value={form.minimum}
                onChange={set("minimum")}
                error={errors.minSubtotalMinor}
                inputMode="decimal"
              />
              <TextField
                label="Usage limit (optional)"
                hint="How many orders may use it. Empty means no limit"
                value={form.limit}
                onChange={set("limit")}
                error={errors.usageLimit}
                inputMode="numeric"
              />
              <TextField label="Starts (optional)" type="date" value={form.starts} onChange={set("starts")} error={errors.startsAt} />
              <TextField label="Ends (optional)" hint="Usable up to the end of this day" type="date" value={form.ends} onChange={set("ends")} error={errors.endsAt} />
            </div>
            <div className={styles.formActions}>
              <Button type="submit" pending={pending}>
                {editing === "new" ? "Create code" : "Save changes"}
              </Button>
              <Button variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
                Cancel
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      <section className={styles.card} aria-labelledby="discount-list-title">
        <h2 id="discount-list-title" className={styles.cardTitle}>
          Discount codes
        </h2>
        {discounts.length === 0 ? (
          <p className={styles.muted}>No discount codes yet. Create one to offer customers money off at checkout.</p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Offer</th>
                  <th scope="col">Status</th>
                  <th scope="col" className={styles.numeric}>
                    Used
                  </th>
                  <th scope="col">Runs</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {discounts.map((discount) => (
                  <tr key={discount.id}>
                    <th scope="row">
                      <span className={styles.code}>{discount.code}</span>
                      {discount.description ? (
                        <>
                          <br />
                          <span className={styles.muted} style={{ fontWeight: 400 }}>
                            {discount.description}
                          </span>
                        </>
                      ) : null}
                    </th>
                    <td>
                      {describeDiscount(discount.type, discount.value, money)}
                      {discount.minSubtotalMinor > 0 ? (
                        <>
                          <br />
                          <span className={styles.muted}>on {money(discount.minSubtotalMinor)} or more</span>
                        </>
                      ) : null}
                    </td>
                    <td>
                      <span className={`${styles.badge} ${STATE_CLASS[discount.state] ?? ""}`}>{DISCOUNT_STATE_LABEL[discount.state]}</span>
                    </td>
                    <td className={styles.numeric}>
                      {discount.timesUsed}
                      {discount.usageLimit !== null ? ` of ${discount.usageLimit}` : ""}
                    </td>
                    <td>
                      {discount.startsAt || discount.endsAt ? (
                        <>
                          {discount.startsAt ? <DateTime value={discount.startsAt} dateOnly /> : "Now"} to{" "}
                          {discount.endsAt ? <DateTime value={discount.endsAt} dateOnly /> : "no end date"}
                        </>
                      ) : (
                        <span className={styles.muted}>Always</span>
                      )}
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        <Button variant="text" onClick={() => open(discount)} aria-label={`Edit ${discount.code}`}>
                          Edit
                        </Button>
                        <Button
                          variant="text"
                          onClick={() => void togglePaused(discount)}
                          pending={busyId === discount.id}
                          aria-label={`${discount.isActive ? "Pause" : "Resume"} ${discount.code}`}
                        >
                          {discount.isActive ? "Pause" : "Resume"}
                        </Button>
                        <Button
                          variant="text"
                          onClick={() => {
                            setRemoveError(null);
                            setRemoving(discount);
                          }}
                          aria-label={`Delete ${discount.code}`}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={removing !== null}
        title={`Delete ${removing?.code ?? "this code"}?`}
        confirmLabel="Delete code"
        pending={pending}
        error={removeError}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      >
        Customers will no longer be able to use it. Orders that already used it keep their discount. To stop a code for a while
        instead, pause it.
      </ConfirmDialog>
    </div>
  );
}
