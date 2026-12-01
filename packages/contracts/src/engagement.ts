import { z } from "zod";
import { pageQuerySchema, paginatedSchema } from "./pagination";
import { productCardSchema, ratingSummarySchema } from "./storefront";

// ---------------------------------------------------------------------------
// Wishlist
// ---------------------------------------------------------------------------

export const wishlistSchema = z.object({ items: z.array(productCardSchema) });
export type Wishlist = z.infer<typeof wishlistSchema>;

/**
 * The ids on the visitor's wishlist, for marking saved products across a page. Unlike the
 * other wishlist endpoints it answers visitors who are not signed in (with an empty list),
 * so every page can ask without producing an error.
 */
export const wishlistIdsSchema = z.object({ signedIn: z.boolean(), productIds: z.array(z.uuid()) });
export type WishlistIds = z.infer<typeof wishlistIdsSchema>;

/** Whether one product is on the signed-in customer's wishlist. */
export const wishlistStatusSchema = z.object({ saved: z.boolean() });

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

export const REVIEW_BODY_MAX_LENGTH = 2_000;

export const reviewInputSchema = z.object({
  rating: z.number("Choose a rating").int("Choose a whole number of stars").min(1, "Choose a rating").max(5, "Choose a rating"),
  body: z
    .string()
    .trim()
    .max(REVIEW_BODY_MAX_LENGTH, `Your review must be ${REVIEW_BODY_MAX_LENGTH.toLocaleString("en")} characters or fewer`)
    .default(""),
});
export type ReviewInput = z.infer<typeof reviewInputSchema>;

export const reviewSchema = z.object({
  id: z.uuid(),
  rating: z.number().int().min(1).max(5),
  body: z.string(),
  /** First name and last initial only, e.g. "Ada O.", so reviewers are not fully identified. */
  authorName: z.string(),
  createdAt: z.iso.datetime(),
});
export type Review = z.infer<typeof reviewSchema>;

export const reviewListSchema = z.object({
  summary: ratingSummarySchema.nullable(),
  /** How many reviews gave each star rating, index 0 = one star … index 4 = five stars. */
  distribution: z.tuple([z.number().int(), z.number().int(), z.number().int(), z.number().int(), z.number().int()]),
  reviews: paginatedSchema(reviewSchema),
});
export type ReviewList = z.infer<typeof reviewListSchema>;

export const reviewQuerySchema = pageQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

/**
 * Whether the signed-in customer may review a product:
 *   eligible       - they have received it and not yet reviewed it
 *   reviewed       - they have a review, which they may edit or delete
 *   not_purchased  - no delivered order of theirs contains it
 */
export const reviewEligibilitySchema = z.object({
  status: z.enum(["eligible", "reviewed", "not_purchased"]),
  review: z.object({ rating: z.number().int(), body: z.string() }).nullable(),
});
export type ReviewEligibility = z.infer<typeof reviewEligibilitySchema>;
