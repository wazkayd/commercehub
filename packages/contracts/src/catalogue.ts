import { z } from "zod";
import { MAX_PRICE_MINOR } from "./money";
import { pageQuerySchema, paginatedSchema } from "./pagination";
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from "./slug";

const slugSchema = z
  .string()
  .trim()
  .max(SLUG_MAX_LENGTH, `Must be ${SLUG_MAX_LENGTH} characters or fewer`)
  .regex(SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens only");

/** Empty or whitespace-only optional text is stored as null rather than "". */
function optionalText(max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer`)
    .nullish()
    .transform((value) => (value ? value : null));
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export const categorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  parentId: z.uuid().nullable(),
  sortOrder: z.number().int(),
});
export type Category = z.infer<typeof categorySchema>;

/** Admin view: also says how much depends on the category, to explain why it cannot be deleted. */
export const adminCategorySchema = categorySchema.extend({
  productCount: z.number().int(),
  childCount: z.number().int(),
});
export type AdminCategory = z.infer<typeof adminCategorySchema>;

export const adminCategoryListSchema = z.object({ items: z.array(adminCategorySchema) });
export type AdminCategoryList = z.infer<typeof adminCategoryListSchema>;

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, "Enter a category name").max(60, "Name must be 60 characters or fewer"),
  /** Omit to derive the slug from the name. */
  slug: slugSchema.optional(),
  description: optionalText(300, "Description"),
  parentId: z.uuid("Choose a valid parent category").nullish().transform((value) => value ?? null),
  sortOrder: z.coerce.number().int().min(0).max(9_999).default(0),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export const productStatusSchema = z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]);
export type ProductStatus = z.infer<typeof productStatusSchema>;

export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

export const SKU_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

const priceSchema = z
  .number("Enter a price")
  .int("Price must be a whole number of minor units")
  .positive("Price must be greater than zero")
  .max(MAX_PRICE_MINOR, "Price is too large");

export const variantInputSchema = z
  .object({
    /** Present when updating an existing variant; absent for a new one. */
    id: z.uuid().optional(),
    sku: z
      .string()
      .trim()
      .toUpperCase()
      .pipe(
        z
          .string()
          .min(3, "SKU must be at least 3 characters")
          .max(40, "SKU must be 40 characters or fewer")
          .regex(SKU_PATTERN, "Use letters, numbers and single hyphens only"),
      ),
    optionValue: optionalText(40, "Option value"),
    priceMinor: priceSchema,
    compareAtPriceMinor: priceSchema.nullish().transform((value) => value ?? null),
    /** Opening stock for a NEW variant. Ignored on existing variants: stock changes go through inventory adjustments. */
    initialStock: z.number().int().min(0, "Stock cannot be negative").max(1_000_000).default(0),
  })
  .superRefine((variant, ctx) => {
    if (variant.compareAtPriceMinor !== null && variant.compareAtPriceMinor <= variant.priceMinor) {
      ctx.addIssue({
        code: "custom",
        path: ["compareAtPriceMinor"],
        message: "The compare-at price must be higher than the price",
      });
    }
  });
export type VariantInput = z.infer<typeof variantInputSchema>;

export const MAX_VARIANTS = 30;

export const productInputSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a product name").max(120, "Name must be 120 characters or fewer"),
    slug: slugSchema.optional(),
    description: z.string().trim().max(5_000, "Description must be 5,000 characters or fewer").default(""),
    categoryId: z.uuid("Choose a category"),
    status: productStatusSchema.default("DRAFT"),
    optionName: optionalText(30, "Option name"),
    variants: z
      .array(variantInputSchema)
      .min(1, "Add at least one variant")
      .max(MAX_VARIANTS, `A product can have at most ${MAX_VARIANTS} variants`),
  })
  .superRefine((product, ctx) => {
    const { variants, optionName } = product;

    if (optionName === null) {
      // No options: the product is sold as exactly one thing.
      if (variants.length !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["optionName"],
          message: "Name the option (for example Colour) to offer more than one variant",
        });
      }
      if (variants[0]?.optionValue) {
        ctx.addIssue({
          code: "custom",
          path: ["optionName"],
          message: "Name the option (for example Colour) that this value belongs to",
        });
      }
    } else {
      const seenValues = new Set<string>();
      variants.forEach((variant, index) => {
        if (!variant.optionValue) {
          ctx.addIssue({ code: "custom", path: ["variants", index, "optionValue"], message: `Enter a ${optionName} value` });
          return;
        }
        const key = variant.optionValue.toLowerCase();
        if (seenValues.has(key)) {
          ctx.addIssue({ code: "custom", path: ["variants", index, "optionValue"], message: "This value is used by another variant" });
        }
        seenValues.add(key);
      });
    }

    const seenSkus = new Set<string>();
    variants.forEach((variant, index) => {
      if (seenSkus.has(variant.sku)) {
        ctx.addIssue({ code: "custom", path: ["variants", index, "sku"], message: "This SKU is used by another variant" });
      }
      seenSkus.add(variant.sku);
    });
  });
export type ProductInput = z.infer<typeof productInputSchema>;
/** The shape a form sends, before defaults and normalisation are applied. */
export type ProductInputRaw = z.input<typeof productInputSchema>;

export const adminVariantSchema = z.object({
  id: z.uuid(),
  sku: z.string(),
  optionValue: z.string().nullable(),
  priceMinor: z.number().int(),
  compareAtPriceMinor: z.number().int().nullable(),
  currency: z.string(),
  stockOnHand: z.number().int(),
  isActive: z.boolean(),
});
export type AdminVariant = z.infer<typeof adminVariantSchema>;

export const productImageSchema = z.object({
  id: z.uuid(),
  /** Path on the web origin, e.g. `/api/media/products/…`. */
  url: z.string(),
  altText: z.string(),
  position: z.number().int(),
});
export type ProductImage = z.infer<typeof productImageSchema>;

export const adminProductSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  status: productStatusSchema,
  category: z.object({ id: z.uuid(), name: z.string() }),
  optionName: z.string().nullable(),
  /** Active variants first, in display order, followed by retired ones. */
  variants: z.array(adminVariantSchema),
  images: z.array(productImageSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type AdminProduct = z.infer<typeof adminProductSchema>;

export const adminProductResponseSchema = z.object({ product: adminProductSchema });

/** One row of the admin product table. */
export const adminProductSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: productStatusSchema,
  categoryName: z.string(),
  imageUrl: z.string().nullable(),
  /** Lowest and highest active variant price; equal when there is one price. */
  minPriceMinor: z.number().int().nullable(),
  maxPriceMinor: z.number().int().nullable(),
  currency: z.string(),
  totalStock: z.number().int(),
  variantCount: z.number().int(),
});
export type AdminProductSummary = z.infer<typeof adminProductSummarySchema>;

export const adminProductListSchema = paginatedSchema(adminProductSummarySchema);
export type AdminProductList = z.infer<typeof adminProductListSchema>;

export const adminProductQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: productStatusSchema.optional(),
  categoryId: z.uuid().optional(),
});
export type AdminProductQuery = z.infer<typeof adminProductQuerySchema>;

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

export const MAX_IMAGES_PER_PRODUCT = 8;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const imageAltTextSchema = z
  .string()
  .trim()
  .min(1, "Describe the image for people who cannot see it")
  .max(160, "Description must be 160 characters or fewer");

export const imageUpdateSchema = z.object({ altText: imageAltTextSchema });
export const imageOrderSchema = z.object({ imageIds: z.array(z.uuid()).min(1).max(MAX_IMAGES_PER_PRODUCT) });
