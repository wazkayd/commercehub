"use client";

import {
  MAX_VARIANTS,
  PRODUCT_STATUS_LABEL,
  adminProductResponseSchema,
  minorToDecimalString,
  parseMoneyToMinor,
  productInputSchema,
  productStatusSchema,
  type AdminCategory,
  type AdminProduct,
  type ProductInputRaw,
} from "@commercehub/contracts";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { orderAsTree } from "@/lib/category-tree";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { SelectField, TextAreaField } from "../ui/FormFields";
import { TextField } from "../ui/TextField";
import styles from "./admin.module.css";

interface VariantDraft {
  /** Stable React key; not sent to the server. */
  key: string;
  /** Set for variants that already exist. */
  id?: string;
  sku: string;
  optionValue: string;
  price: string;
  compareAtPrice: string;
  initialStock: string;
  /** Current stock of an existing variant, shown read-only. */
  stockOnHand?: number;
}

interface ProductFormProps {
  categories: AdminCategory[];
  /** Present when editing; absent when creating. */
  product?: AdminProduct;
}

function draftsFrom(product: AdminProduct | undefined): VariantDraft[] {
  const active = product?.variants.filter((variant) => variant.isActive) ?? [];
  if (active.length === 0) return [emptyDraft()];
  return active.map((variant) => ({
    key: variant.id,
    id: variant.id,
    sku: variant.sku,
    optionValue: variant.optionValue ?? "",
    price: minorToDecimalString(variant.priceMinor),
    compareAtPrice: variant.compareAtPriceMinor === null ? "" : minorToDecimalString(variant.compareAtPriceMinor),
    initialStock: "",
    stockOnHand: variant.stockOnHand,
  }));
}

let draftCounter = 0;
function emptyDraft(): VariantDraft {
  draftCounter += 1;
  return { key: `new-${draftCounter}`, sku: "", optionValue: "", price: "", compareAtPrice: "", initialStock: "" };
}

const MONEY_ERROR = "Enter an amount such as 12500 or 12,500.50";

export function ProductForm({ categories, product }: ProductFormProps) {
  const router = useRouter();
  const [hasOptions, setHasOptions] = useState(Boolean(product?.optionName));
  const [variants, setVariants] = useState<VariantDraft[]>(() => draftsFrom(product));
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  const retired = product?.variants.filter((variant) => !variant.isActive) ?? [];
  const visibleVariants = hasOptions ? variants : variants.slice(0, 1);

  function updateVariant(key: string, patch: Partial<VariantDraft>) {
    setVariants((current) => current.map((variant) => (variant.key === key ? { ...variant, ...patch } : variant)));
  }

  function showErrors(errors: Record<string, string>, message: string | null) {
    setFieldErrors(errors);
    setFormError(message ?? (Object.keys(errors).length > 0 ? "Check the highlighted fields and try again." : null));
    setSaved(false);
    // Move focus to the summary so keyboard and screen-reader users learn the save failed.
    requestAnimationFrame(() => summaryRef.current?.focus());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const values = Object.fromEntries(new FormData(event.currentTarget));
    const errors: Record<string, string> = {};

    // Convert typed amounts to integer minor units here, at the edge. A value that does not
    // parse is reported on its own field instead of being sent as NaN.
    const variantPayload = visibleVariants.map((variant, index) => {
      const priceMinor = parseMoneyToMinor(variant.price);
      if (priceMinor === null) errors[`variants.${index}.priceMinor`] = variant.price.trim() ? MONEY_ERROR : "Enter a price";

      let compareAtPriceMinor: number | null = null;
      if (variant.compareAtPrice.trim()) {
        compareAtPriceMinor = parseMoneyToMinor(variant.compareAtPrice);
        if (compareAtPriceMinor === null) errors[`variants.${index}.compareAtPriceMinor`] = MONEY_ERROR;
      }

      let initialStock = 0;
      if (!variant.id && variant.initialStock.trim()) {
        initialStock = /^\d+$/.test(variant.initialStock.trim()) ? Number(variant.initialStock) : Number.NaN;
        if (Number.isNaN(initialStock)) errors[`variants.${index}.initialStock`] = "Enter a whole number";
      }

      return {
        ...(variant.id ? { id: variant.id } : {}),
        sku: variant.sku,
        optionValue: hasOptions ? variant.optionValue : null,
        priceMinor: priceMinor ?? 1,
        compareAtPriceMinor,
        initialStock: Number.isNaN(initialStock) ? 0 : initialStock,
      };
    });

    const payload: ProductInputRaw = {
      name: String(values.name ?? ""),
      slug: values.slug ? String(values.slug) : undefined,
      description: String(values.description ?? ""),
      categoryId: String(values.categoryId ?? ""),
      status: productStatusSchema.parse(values.status),
      optionName: hasOptions ? String(values.optionName ?? "") : null,
      variants: variantPayload,
    };

    const parsed = productInputSchema.safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
    }
    if (hasOptions && !String(values.optionName ?? "").trim()) errors.optionName ??= "Name the option, for example Colour";
    if (Object.keys(errors).length > 0 || !parsed.success) {
      showErrors(errors, null);
      return;
    }

    setPending(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const response = await apiRequest(product ? `/admin/products/${product.id}` : "/admin/products", {
        method: product ? "PUT" : "POST",
        body: parsed.data,
        schema: adminProductResponseSchema,
      });

      if (!product) {
        // Continue on the edit screen, where images can be added.
        router.replace(`/admin/products/${response.product.id}?created=1`);
        return;
      }
      setVariants(draftsFrom(response.product));
      setSaved(true);
      setPending(false);
      router.refresh();
    } catch (error) {
      setPending(false);
      if (error instanceof ApiRequestError) {
        showErrors(error.fieldErrors(), error.issues.length > 0 ? null : error.message);
      } else {
        showErrors({}, "Something went wrong. Please try again.");
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className={styles.stackLarge}>
      <div ref={summaryRef} tabIndex={-1}>
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        {saved && !formError ? <Alert tone="success">Changes saved.</Alert> : null}
      </div>

      <section className={`${styles.card} ${styles.stack}`} aria-labelledby="details-title">
        <h2 id="details-title" className={styles.cardTitle}>
          Details
        </h2>
        <TextField label="Name" name="name" defaultValue={product?.name ?? ""} required error={fieldErrors.name} />
        {product ? (
          <TextField
            label="Web address"
            name="slug"
            defaultValue={product.slug}
            hint="Changing this breaks existing links to the product."
            autoCapitalize="none"
            spellCheck={false}
            error={fieldErrors.slug}
          />
        ) : null}
        <TextAreaField
          label="Description"
          name="description"
          defaultValue={product?.description ?? ""}
          error={fieldErrors.description}
        />
        <div className={styles.twoColumns}>
          <SelectField label="Category" name="categoryId" defaultValue={product?.category.id ?? ""} required error={fieldErrors.categoryId}>
            <option value="" disabled>
              Choose a category
            </option>
            {orderAsTree(categories).map((category) => (
              <option key={category.id} value={category.id}>
                {category.parentId ? `— ${category.name}` : category.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Status"
            name="status"
            defaultValue={product?.status ?? "DRAFT"}
            hint="Only active products appear in the store."
            error={fieldErrors.status}
          >
            {productStatusSchema.options.map((status) => (
              <option key={status} value={status}>
                {PRODUCT_STATUS_LABEL[status]}
              </option>
            ))}
          </SelectField>
        </div>
      </section>

      <section className={`${styles.card} ${styles.stack}`} aria-labelledby="pricing-title">
        <h2 id="pricing-title" className={styles.cardTitle}>
          Pricing and stock
        </h2>

        <label className={styles.checkbox}>
          <input type="checkbox" checked={hasOptions} onChange={(event) => setHasOptions(event.target.checked)} />
          This product comes in several versions, such as colours or sizes
        </label>

        {hasOptions ? (
          <TextField
            label="Option name"
            name="optionName"
            defaultValue={product?.optionName ?? ""}
            placeholder="Colour"
            hint="What differs between versions."
            error={fieldErrors.optionName}
          />
        ) : null}

        {visibleVariants.map((variant, index) => {
          const error = (field: string) => fieldErrors[`variants.${index}.${field}`];
          return (
            <fieldset key={variant.key} className={styles.fieldset}>
              <legend className={styles.legend}>
                {hasOptions ? `Version ${index + 1}${variant.optionValue ? `: ${variant.optionValue}` : ""}` : "Price and stock"}
              </legend>
              <div className={styles.variant}>
                {hasOptions ? (
                  <TextField
                    label="Value"
                    value={variant.optionValue}
                    onChange={(event) => updateVariant(variant.key, { optionValue: event.target.value })}
                    placeholder="Midnight Black"
                    error={error("optionValue")}
                  />
                ) : null}
                <TextField
                  label="SKU"
                  value={variant.sku}
                  onChange={(event) => updateVariant(variant.key, { sku: event.target.value })}
                  autoCapitalize="characters"
                  spellCheck={false}
                  error={error("sku")}
                />
                <TextField
                  label="Price (₦)"
                  value={variant.price}
                  onChange={(event) => updateVariant(variant.key, { price: event.target.value })}
                  inputMode="decimal"
                  error={error("priceMinor")}
                />
                <TextField
                  label="Compare-at price (₦)"
                  value={variant.compareAtPrice}
                  onChange={(event) => updateVariant(variant.key, { compareAtPrice: event.target.value })}
                  inputMode="decimal"
                  hint="Optional. Shown struck through."
                  error={error("compareAtPriceMinor")}
                />
                {variant.id ? (
                  <TextField
                    label="In stock"
                    value={String(variant.stockOnHand ?? 0)}
                    readOnly
                    disabled
                    hint="Change in Inventory."
                  />
                ) : (
                  <TextField
                    label="Opening stock"
                    value={variant.initialStock}
                    onChange={(event) => updateVariant(variant.key, { initialStock: event.target.value })}
                    inputMode="numeric"
                    placeholder="0"
                    error={error("initialStock")}
                  />
                )}
                {hasOptions && visibleVariants.length > 1 ? (
                  <Button
                    variant="text"
                    className={styles.variantRemove}
                    onClick={() => setVariants((current) => current.filter((item) => item.key !== variant.key))}
                    aria-label={`Remove version ${index + 1}${variant.optionValue ? `, ${variant.optionValue}` : ""}`}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            </fieldset>
          );
        })}
        {fieldErrors.variants ? <Alert tone="danger">{fieldErrors.variants}</Alert> : null}

        {hasOptions ? (
          <div>
            <Button
              variant="secondary"
              onClick={() => setVariants((current) => [...current, emptyDraft()])}
              disabled={variants.length >= MAX_VARIANTS}
            >
              Add another version
            </Button>
          </div>
        ) : null}

        {retired.length > 0 ? (
          <p className={styles.muted}>
            Retired versions kept for order history: {retired.map((variant) => variant.sku).join(", ")}. Their SKUs
            cannot be reused.
          </p>
        ) : null}
      </section>

      <div className={styles.actions}>
        <Button type="submit" pending={pending}>
          {product ? "Save changes" : "Create product"}
        </Button>
      </div>
    </form>
  );
}
