import type { ProductCard, Review, ReviewEligibility, ReviewInput, ReviewList } from "@commercehub/contracts";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import type { StorefrontService } from "../catalogue/storefront.service";

/** "Ada Obi" -> "Ada O." A reviewer is recognisable to themselves without being fully named in public. */
export function publicAuthorName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const [first, ...rest] = parts;
  if (!first) return "Customer";
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first;
}

export function createEngagementService(db: PrismaClient, storefront: StorefrontService) {
  /** Resolves a public product by slug. Hidden products behave as if they do not exist. */
  async function publicProduct(slug: string): Promise<{ id: string }> {
    const product = await db.product.findFirst({ where: { slug, status: "ACTIVE" }, select: { id: true } });
    if (!product) throw HttpError.notFound("Product not found");
    return product;
  }

  /** True once a delivered order of this customer's contains the product. */
  async function hasReceived(userId: string, productId: string): Promise<boolean> {
    const order = await db.order.findFirst({
      where: { userId, status: "DELIVERED", items: { some: { variant: { productId } } } },
      select: { id: true },
    });
    return order !== null;
  }

  return {
    // ---- Wishlist ---------------------------------------------------------

    async wishlist(userId: string): Promise<ProductCard[]> {
      const items = await db.wishlistItem.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { productId: "asc" }],
        select: { productId: true },
      });
      // A saved product that has since been withdrawn is not shown, but stays saved in case it returns.
      return storefront.cardsByIds(items.map((item) => item.productId));
    },

    /** Ids of saved products still on sale, without loading the cards. */
    async savedIds(userId: string): Promise<string[]> {
      const items = await db.wishlistItem.findMany({
        where: { userId, product: { status: "ACTIVE" } },
        select: { productId: true },
      });
      return items.map((item) => item.productId);
    },

    async isSaved(userId: string, productId: string): Promise<boolean> {
      const item = await db.wishlistItem.findUnique({ where: { userId_productId: { userId, productId } }, select: { userId: true } });
      return item !== null;
    },

    /** Idempotent: saving a product twice leaves one entry. */
    async save(userId: string, productId: string): Promise<void> {
      const product = await db.product.findFirst({ where: { id: productId, status: "ACTIVE" }, select: { id: true } });
      if (!product) throw HttpError.notFound("Product not found");
      await db.wishlistItem.upsert({
        where: { userId_productId: { userId, productId } },
        create: { userId, productId },
        update: {},
      });
    },

    /** Idempotent: removing something that is not saved succeeds. */
    async unsave(userId: string, productId: string): Promise<void> {
      await db.wishlistItem.deleteMany({ where: { userId, productId } });
    },

    // ---- Reviews ----------------------------------------------------------

    async listReviews(slug: string, page: number, pageSize: number): Promise<ReviewList> {
      const product = await publicProduct(slug);
      const where = { productId: product.id };

      const [rows, groups] = await Promise.all([
        db.review.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: { user: { select: { name: true } } },
        }),
        db.review.groupBy({ by: ["rating"], where, _count: { _all: true } }),
      ]);

      const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
      for (const group of groups) distribution[group.rating - 1] = group._count._all;
      const count = distribution.reduce((sum, value) => sum + value, 0);
      const total = distribution.reduce((sum, value, index) => sum + value * (index + 1), 0);

      const reviews: Review[] = rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        body: row.body,
        authorName: publicAuthorName(row.user.name),
        createdAt: row.createdAt.toISOString(),
      }));
      return {
        summary: count > 0 ? { average: Math.round((total / count) * 10) / 10, count } : null,
        distribution,
        reviews: { items: reviews, page, pageSize, total: count },
      };
    },

    async eligibility(userId: string, slug: string): Promise<ReviewEligibility> {
      const product = await publicProduct(slug);
      const existing = await db.review.findUnique({ where: { productId_userId: { productId: product.id, userId } } });
      if (existing) return { status: "reviewed", review: { rating: existing.rating, body: existing.body } };
      return { status: (await hasReceived(userId, product.id)) ? "eligible" : "not_purchased", review: null };
    },

    /**
     * Creates the customer's review, or replaces the one they have. Only customers with a
     * delivered order containing the product may review it; the check is made here on every
     * write, so it cannot be skipped by calling the endpoint directly.
     */
    async writeReview(userId: string, slug: string, input: ReviewInput): Promise<void> {
      const product = await publicProduct(slug);
      if (!(await hasReceived(userId, product.id))) {
        throw new HttpError("FORBIDDEN", "Only customers who have received this product can review it");
      }
      // One review per customer per product is guaranteed by the unique index; upsert makes
      // two simultaneous submissions resolve to a single row.
      await db.review.upsert({
        where: { productId_userId: { productId: product.id, userId } },
        create: { productId: product.id, userId, rating: input.rating, body: input.body },
        update: { rating: input.rating, body: input.body },
      });
    },

    async deleteReview(userId: string, slug: string): Promise<void> {
      const product = await publicProduct(slug);
      await db.review.deleteMany({ where: { productId: product.id, userId } });
    },
  };
}

export type EngagementService = ReturnType<typeof createEngagementService>;
