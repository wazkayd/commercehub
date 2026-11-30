"use client";

import {
  adjustmentReasonSchema,
  inventoryItemResponseSchema,
  stockAdjustmentSchema,
  type AdjustmentReason,
  type InventoryItem,
} from "@commercehub/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { SelectField, TextAreaField } from "../ui/FormFields";
import { TextField } from "../ui/TextField";
import styles from "./admin.module.css";
import detail from "./detail.module.css";

/** Each reason fixes the direction of the change, so the merchant only enters a positive count. */
const REASONS: Record<AdjustmentReason, { label: string; direction: 1 | -1 | 0; quantityLabel: string }> = {
  RESTOCK: { label: "Restock (add stock)", direction: 1, quantityLabel: "Units received" },
  DAMAGE: { label: "Damaged or lost (remove stock)", direction: -1, quantityLabel: "Units to remove" },
  CORRECTION: { label: "Stock count correction", direction: 0, quantityLabel: "Change in units (use a minus sign to reduce)" },
};

function itemLabel(item: InventoryItem): string {
  return item.optionValue ? `${item.productName}, ${item.optionValue}` : item.productName;
}

export function InventoryTable({ items }: { items: InventoryItem[] }) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<InventoryItem | null>(null);
  const [reason, setReason] = useState<AdjustmentReason>("RESTOCK");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (target && !dialog.open) dialog.showModal();
    if (!target && dialog.open) dialog.close();
  }, [target]);

  function open(item: InventoryItem) {
    setReason("RESTOCK");
    setFormError(null);
    setFieldErrors({});
    setTarget(item);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || pending) return;

    const values = Object.fromEntries(new FormData(event.currentTarget));
    const typed = String(values.quantity ?? "").trim();
    const { direction } = REASONS[reason];
    // Restock and damage take a plain count; a correction may be signed.
    const valid = direction === 0 ? /^-?\d+$/.test(typed) : /^\d+$/.test(typed);
    if (!valid) {
      setFieldErrors({ quantityDelta: direction === 0 ? "Enter a whole number, such as 3 or -3" : "Enter a whole number" });
      return;
    }
    const quantityDelta = direction === 0 ? Number(typed) : Number(typed) * direction;

    const parsed = stockAdjustmentSchema.safeParse({ variantId: target.variantId, quantityDelta, reason, note: values.note });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
      setFieldErrors(errors);
      return;
    }

    setPending(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const { item } = await apiRequest("/admin/inventory/adjustments", { method: "POST", body: parsed.data, schema: inventoryItemResponseSchema });
      setNotice(`${itemLabel(item)} now has ${item.stockOnHand} in stock.`);
      setTarget(null);
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFieldErrors(error.fieldErrors());
        setFormError(error.issues.length > 0 ? null : error.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.stack}>
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col">SKU</th>
              <th scope="col" className={styles.numeric}>
                In stock
              </th>
              <th scope="col" className={styles.numeric}>
                Low-stock level
              </th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.variantId}>
                <td data-label="Product">
                  <Link href={`/admin/products/${item.productId}`} className={styles.rowLink}>
                    {item.productName}
                  </Link>
                  {item.optionValue ? <span className={styles.muted}> · {item.optionValue}</span> : null}
                  {!item.isSellable ? <span className={`${styles.badge} ${styles.badgeNeutral}`}>Not on sale</span> : null}
                </td>
                <td data-label="SKU">{item.sku}</td>
                <td data-label="In stock" className={styles.numeric}>
                  <span className={item.isLow && item.isSellable ? detail.lowStock : undefined}>{item.stockOnHand}</span>
                  {item.isLow && item.isSellable ? <span className={`${styles.badge} ${styles.badgeDanger}`}>Low</span> : null}
                </td>
                <td data-label="Low-stock level" className={styles.numeric}>
                  {item.lowStockThreshold}
                </td>
                <td data-label="Actions">
                  <div className={styles.actions}>
                    <Button variant="text" onClick={() => open(item)} aria-label={`Adjust stock for ${itemLabel(item)}`}>
                      Adjust
                    </Button>
                    <Link href={`/admin/inventory/${item.variantId}`} className={styles.rowLink} aria-label={`Stock history for ${itemLabel(item)}`}>
                      History
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dialog
        ref={dialogRef}
        className={detail.dialogForm}
        aria-labelledby="adjust-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!pending) setTarget(null);
        }}
      >
        {target ? (
          // Keyed by item so the fields are empty each time the dialog opens.
          <form key={target.variantId} onSubmit={handleSubmit} noValidate className={styles.stack}>
            <div>
              <h2 id="adjust-title" className={styles.cardTitle}>
                Adjust stock
              </h2>
              <p className={styles.muted}>
                {itemLabel(target)} · {target.sku} · {target.stockOnHand} in stock now
              </p>
            </div>
            {formError ? <Alert tone="danger">{formError}</Alert> : null}

            <SelectField
              label="Reason"
              name="reason"
              value={reason}
              onChange={(event) => {
                setReason(adjustmentReasonSchema.parse(event.target.value));
                setFieldErrors({});
              }}
            >
              {adjustmentReasonSchema.options.map((option) => (
                <option key={option} value={option}>
                  {REASONS[option].label}
                </option>
              ))}
            </SelectField>
            <TextField label={REASONS[reason].quantityLabel} name="quantity" inputMode="numeric" autoComplete="off" error={fieldErrors.quantityDelta} />
            <TextAreaField
              label="Note"
              name="note"
              rows={2}
              hint={reason === "CORRECTION" ? "Required. Explain what the recount found." : "Optional. Kept in the stock history."}
              error={fieldErrors.note}
            />

            <div className={styles.actions}>
              <Button type="submit" pending={pending}>
                Save adjustment
              </Button>
              <Button variant="secondary" onClick={() => setTarget(null)} disabled={pending}>
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </dialog>
    </div>
  );
}
