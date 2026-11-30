import { z } from "zod";
import { MAX_QUANTITY_PER_ITEM } from "./storefront";

const quantitySchema = z
  .number("Enter a quantity")
  .int("Quantity must be a whole number")
  .min(1, "Quantity must be at least 1")
  .max(MAX_QUANTITY_PER_ITEM, `You can order at most ${MAX_QUANTITY_PER_ITEM} of one item`);

/** The client names a variant and a quantity. It never sends a price: the server looks it up. */
export const addCartItemSchema = z.object({
  variantId: z.uuid("Choose a product option"),
  quantity: quantitySchema.default(1),
});
export type AddCartItem = z.infer<typeof addCartItemSchema>;

export const updateCartItemSchema = z.object({ quantity: quantitySchema });
export type UpdateCartItem = z.infer<typeof updateCartItemSchema>;

/**
 * Whether a line can be bought as it stands:
 *   ok                  - nothing to resolve
 *   insufficient_stock  - fewer are available than the customer asked for
 *   out_of_stock        - none are available
 *   unavailable         - the product or version is no longer sold
 */
export const cartLineStatusSchema = z.enum(["ok", "insufficient_stock", "out_of_stock", "unavailable"]);
export type CartLineStatus = z.infer<typeof cartLineStatusSchema>;

export const cartLineSchema = z.object({
  id: z.uuid(),
  variantId: z.uuid(),
  productName: z.string(),
  productSlug: z.string(),
  optionName: z.string().nullable(),
  optionValue: z.string().nullable(),
  sku: z.string(),
  image: z.object({ url: z.string(), altText: z.string() }).nullable(),
  /** The variant's current price, read from the catalogue at response time. */
  unitPriceMinor: z.number().int(),
  compareAtPriceMinor: z.number().int().nullable(),
  quantity: z.number().int(),
  /** How many can be bought right now: stock capped at the per-item limit. 0 when none. */
  availableQuantity: z.number().int(),
  /** unitPriceMinor multiplied by the quantity that can actually be bought. */
  lineTotalMinor: z.number().int(),
  status: cartLineStatusSchema,
  /** Set when the price differs from the one the customer last saw. */
  priceChangedFromMinor: z.number().int().nullable(),
});
export type CartLine = z.infer<typeof cartLineSchema>;

export const cartSchema = z.object({
  items: z.array(cartLineSchema),
  /** Total units across all lines, for the header badge. */
  itemCount: z.number().int(),
  /** Sum of line totals. Delivery is added at checkout. */
  subtotalMinor: z.number().int(),
  currency: z.string(),
  /** True when a line needs attention (stock, availability or price) before checkout. */
  needsReview: z.boolean(),
});
export type Cart = z.infer<typeof cartSchema>;

export const cartResponseSchema = z.object({ cart: cartSchema });
