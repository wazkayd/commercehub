import { z } from "zod";
import { MAX_PRICE_MINOR } from "./money";
import { paginatedSchema } from "./pagination";

/** How many of one item a customer may put in the cart at once. */
export const MAX_QUANTITY_PER_ITEM = 10;
/** At or below this many units, the storefront says "low stock". */
export const LOW_STOCK_THRESHOLD = 5;

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

const storefrontCategoryBase = z.object({
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  /** Active products in this category, including its sub-categories. */
  productCount: z.number().int(),
});

export const storefrontCategorySchema = storefrontCategoryBase.extend({
  children: z.array(storefrontCategoryBase),
});
export type StorefrontCategory = z.infer<typeof storefrontCategorySchema>;

export const storefrontCategoryListSchema = z.object({ items: z.array(storefrontCategorySchema) });

// ---------------------------------------------------------------------------
// Product listing
// ---------------------------------------------------------------------------

export const productSortSchema = z.enum(["newest", "bestselling", "price_asc", "price_desc", "name"]);
export type ProductSort = z.infer<typeof productSortSchema>;

export const PRODUCT_SORT_LABEL: Record<ProductSort, string> = {
  newest: "Newest",
  bestselling: "Best selling",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
  name: "Name: A to Z",
};

export const STOREFRONT_PAGE_SIZE = 12;
/** A product counts as new for this many days after it is added. */
export const NEW_PRODUCT_DAYS = 21;
/** How many of the best-selling products carry the "Bestseller" badge. */
export const BESTSELLER_BADGE_COUNT = 4;

/** Query-string booleans: only the literal "true" switches a filter on. */
const flag = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

const priceBound = z.coerce.number().int().min(0).max(MAX_PRICE_MINOR).optional();

export const storefrontProductQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  /** Category slug. A top-level category includes its sub-categories. */
  category: z.string().trim().max(80).optional(),
  /** Price bounds in minor units, compared with each product's lowest price. */
  minPrice: priceBound,
  maxPrice: priceBound,
  sale: flag,
  inStock: flag,
  sort: productSortSchema.default("newest"),
  page: z.coerce.number().int().min(1).max(1_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(STOREFRONT_PAGE_SIZE),
});
export type StorefrontProductQuery = z.infer<typeof storefrontProductQuerySchema>;

/** Review summary for a product. Null until at least one customer has reviewed it: no invented ratings. */
export const ratingSummarySchema = z.object({
  /** Mean rating, 1 to 5, rounded to one decimal place. */
  average: z.number().min(1).max(5),
  count: z.number().int().positive(),
});
export type RatingSummary = z.infer<typeof ratingSummarySchema>;

export const productCardSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  categoryName: z.string(),
  /** First paragraph of the description, shortened for the card. */
  summary: z.string(),
  image: z.object({ url: z.string(), altText: z.string() }).nullable(),
  /** Lowest price among the versions on sale. */
  priceMinor: z.number().int(),
  /** The "was" price of that cheapest version, when it is discounted. */
  compareAtPriceMinor: z.number().int().nullable(),
  /** True when versions have different prices, so the card says "From". */
  hasPriceRange: z.boolean(),
  currency: z.string(),
  inStock: z.boolean(),
  rating: ratingSummarySchema.nullable(),
  /** Added within the last NEW_PRODUCT_DAYS days. */
  isNew: z.boolean(),
  /** Among the store's best-selling products, by units in paid orders. */
  isBestseller: z.boolean(),
  /**
   * Set when the product has exactly one version and it is in stock, so the card can add it
   * to the cart directly. Otherwise the customer chooses a version on the product page.
   */
  quickAddVariantId: z.uuid().nullable(),
});
export type ProductCard = z.infer<typeof productCardSchema>;

export const productCardListSchema = paginatedSchema(productCardSchema);
export type ProductCardList = z.infer<typeof productCardListSchema>;

// ---------------------------------------------------------------------------
// Product detail
// ---------------------------------------------------------------------------

export const availabilitySchema = z.enum(["in_stock", "low_stock", "out_of_stock"]);
export type Availability = z.infer<typeof availabilitySchema>;

/**
 * A purchasable version as the public sees it. The exact stock count is deliberately
 * not exposed: customers get an availability level and the most they may order.
 */
export const storefrontVariantSchema = z.object({
  id: z.uuid(),
  sku: z.string(),
  optionValue: z.string().nullable(),
  priceMinor: z.number().int(),
  compareAtPriceMinor: z.number().int().nullable(),
  currency: z.string(),
  availability: availabilitySchema,
  /** 0 when out of stock; otherwise capped at MAX_QUANTITY_PER_ITEM. */
  maxQuantity: z.number().int(),
});
export type StorefrontVariant = z.infer<typeof storefrontVariantSchema>;

const categoryRef = z.object({ name: z.string(), slug: z.string() });

export const storefrontProductSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  category: categoryRef.extend({ parent: categoryRef.nullable() }),
  optionName: z.string().nullable(),
  variants: z.array(storefrontVariantSchema).min(1),
  images: z.array(z.object({ id: z.uuid(), url: z.string(), altText: z.string() })),
  rating: ratingSummarySchema.nullable(),
});
export type StorefrontProduct = z.infer<typeof storefrontProductSchema>;

export const storefrontProductResponseSchema = z.object({
  product: storefrontProductSchema,
  /** Other active products from the same category. */
  related: z.array(productCardSchema),
});
export type StorefrontProductResponse = z.infer<typeof storefrontProductResponseSchema>;
