import {
  BESTSELLER_BADGE_COUNT,
  LOW_STOCK_THRESHOLD,
  MAX_QUANTITY_PER_ITEM,
  NEW_PRODUCT_DAYS,
  shortSummary,
  type Availability,
  type ProductCard,
  type ProductCardList,
  type RatingSummary,
  type StorefrontCategory,
  type StorefrontProductQuery,
  type StorefrontProductResponse,
} from "@commercehub/contracts";
import { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";

interface StorefrontOptions {
  currency: string;
  mediaBaseUrl: string;
  now?: () => Date;
}

const RELATED_LIMIT = 4;

/** What a card needs. Only ACTIVE products and active variants are ever selected. */
const cardSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  createdAt: true,
  category: { select: { name: true } },
  images: { orderBy: { position: "asc" }, take: 1, select: { storageKey: true, altText: true } },
  variants: {
    where: { isActive: true },
    select: { id: true, priceMinor: true, compareAtPriceMinor: true, stockOnHand: true },
  },
} satisfies Prisma.ProductSelect;

type CardRow = Prisma.ProductGetPayload<{ select: typeof cardSelect }>;

function availabilityOf(stock: number): Availability {
  if (stock <= 0) return "out_of_stock";
  return stock <= LOW_STOCK_THRESHOLD ? "low_stock" : "in_stock";
}

/** Escapes the LIKE wildcards so a search for "100%" matches the literal text. */
function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

const ORDER_BY: Record<StorefrontProductQuery["sort"], Prisma.Sql> = {
  newest: Prisma.sql`p.created_at DESC, p.id DESC`,
  bestselling: Prisma.sql`COALESCE(s.sold, 0) DESC, p.created_at DESC, p.id DESC`,
  price_asc: Prisma.sql`v.min_price ASC, p.id ASC`,
  price_desc: Prisma.sql`v.min_price DESC, p.id DESC`,
  name: Prisma.sql`LOWER(p.name) ASC, p.id ASC`,
};

export function createStorefrontService(db: PrismaClient, options: StorefrontOptions) {
  const now = options.now ?? (() => new Date());
  const imageUrl = (storageKey: string) => `${options.mediaBaseUrl}/${storageKey}`;

  /** Review averages for the given products. Products without reviews are simply absent. */
  async function ratingsFor(productIds: string[]): Promise<Map<string, RatingSummary>> {
    if (productIds.length === 0) return new Map();
    const groups = await db.review.groupBy({
      by: ["productId"],
      where: { productId: { in: productIds } },
      _avg: { rating: true },
      _count: { _all: true },
    });
    return new Map(
      groups.map((group) => [
        group.productId,
        { average: Math.round((group._avg.rating ?? 0) * 10) / 10, count: group._count._all },
      ]),
    );
  }

  /** Units of each product in orders that were paid for. Unpaid and cancelled orders do not count. */
  const SOLD_UNITS = Prisma.sql`
    SELECT pv.product_id, SUM(oi.quantity) AS sold
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN product_variants pv ON pv.id = oi.variant_id
    WHERE o.status IN ('PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED')
    GROUP BY pv.product_id
  `;

  async function bestsellerIds(): Promise<Set<string>> {
    const rows = await db.$queryRaw<Array<{ product_id: string }>>`
      SELECT s.product_id FROM (${SOLD_UNITS}) s
      JOIN products p ON p.id = s.product_id AND p.status = 'ACTIVE'
      ORDER BY s.sold DESC, p.created_at DESC, p.id DESC
      LIMIT ${BESTSELLER_BADGE_COUNT}
    `;
    return new Set(rows.map((row) => row.product_id));
  }

  function toCard(row: CardRow, ratings: Map<string, RatingSummary>, bestsellers: Set<string>): ProductCard | null {
    // The cheapest version sets the headline price; ties go to the one that is discounted.
    const cheapest = [...row.variants].sort(
      (a, b) => a.priceMinor - b.priceMinor || (b.compareAtPriceMinor ?? 0) - (a.compareAtPriceMinor ?? 0),
    )[0];
    if (!cheapest) return null; // a product with no active versions cannot be sold or shown

    const image = row.images[0];
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      categoryName: row.category.name,
      summary: shortSummary(row.description),
      image: image ? { url: imageUrl(image.storageKey), altText: image.altText } : null,
      priceMinor: cheapest.priceMinor,
      compareAtPriceMinor: cheapest.compareAtPriceMinor,
      hasPriceRange: row.variants.some((variant) => variant.priceMinor !== cheapest.priceMinor),
      currency: options.currency,
      inStock: row.variants.some((variant) => variant.stockOnHand > 0),
      rating: ratings.get(row.id) ?? null,
      isNew: now().getTime() - row.createdAt.getTime() < NEW_PRODUCT_DAYS * 24 * 60 * 60 * 1000,
      isBestseller: bestsellers.has(row.id),
      quickAddVariantId: row.variants.length === 1 && row.variants[0]!.stockOnHand > 0 ? row.variants[0]!.id : null,
    };
  }

  /** Loads cards for the given ids, preserving the order of `ids`. */
  async function cardsFor(ids: string[]): Promise<ProductCard[]> {
    if (ids.length === 0) return [];
    const [rows, ratings, bestsellers] = await Promise.all([
      db.product.findMany({ where: { id: { in: ids }, status: "ACTIVE" }, select: cardSelect }),
      ratingsFor(ids),
      bestsellerIds(),
    ]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      const card = row ? toCard(row, ratings, bestsellers) : null;
      return card ? [card] : [];
    });
  }

  return {
    /** Cards for specific products, in the order given. Hidden products are left out. */
    cardsByIds: cardsFor,

    /** Two-level category tree. Counts cover ACTIVE products, with parents including their children. */
    async listCategories(): Promise<StorefrontCategory[]> {
      const [categories, counts] = await Promise.all([
        db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
        db.product.groupBy({
          by: ["categoryId"],
          where: { status: "ACTIVE", variants: { some: { isActive: true } } },
          _count: { _all: true },
        }),
      ]);
      const own = new Map(counts.map((row) => [row.categoryId, row._count._all]));

      return categories
        .filter((category) => category.parentId === null)
        .map((parent) => {
          const children = categories
            .filter((category) => category.parentId === parent.id)
            .map((child) => ({
              name: child.name,
              slug: child.slug,
              description: child.description,
              productCount: own.get(child.id) ?? 0,
            }));
          return {
            name: parent.name,
            slug: parent.slug,
            description: parent.description,
            productCount: (own.get(parent.id) ?? 0) + children.reduce((sum, child) => sum + child.productCount, 0),
            children,
          };
        });
    },

    /**
     * Filtering and sorting depend on values aggregated across a product's versions (lowest
     * price, total stock), which Prisma's query builder cannot order by. So the matching ids
     * come from one parameterised SQL query, and the cards are then loaded through Prisma.
     * Every user-supplied value is a bound parameter; none is concatenated into the SQL.
     */
    async listProducts(query: StorefrontProductQuery): Promise<ProductCardList> {
      const conditions: Prisma.Sql[] = [Prisma.sql`p.status = 'ACTIVE'`];

      if (query.q) {
        const pattern = likePattern(query.q);
        conditions.push(
          Prisma.sql`(p.name ILIKE ${pattern} ESCAPE '\\' OR p.description ILIKE ${pattern} ESCAPE '\\' OR c.name ILIKE ${pattern} ESCAPE '\\')`,
        );
      }
      if (query.category) {
        conditions.push(Prisma.sql`(c.slug = ${query.category} OR parent.slug = ${query.category})`);
      }
      if (query.minPrice !== undefined) conditions.push(Prisma.sql`v.min_price >= ${query.minPrice}`);
      if (query.maxPrice !== undefined) conditions.push(Prisma.sql`v.min_price <= ${query.maxPrice}`);
      if (query.sale) conditions.push(Prisma.sql`v.on_sale`);
      if (query.inStock) conditions.push(Prisma.sql`v.stock > 0`);

      const matching = Prisma.sql`
        FROM products p
        JOIN (
          SELECT product_id,
                 MIN(price_minor) AS min_price,
                 SUM(stock_on_hand) AS stock,
                 BOOL_OR(compare_at_price_minor IS NOT NULL) AS on_sale
          FROM product_variants
          WHERE is_active
          GROUP BY product_id
        ) v ON v.product_id = p.id
        JOIN categories c ON c.id = p.category_id
        LEFT JOIN categories parent ON parent.id = c.parent_id
        LEFT JOIN (${SOLD_UNITS}) s ON s.product_id = p.id
        WHERE ${Prisma.join(conditions, " AND ")}
      `;

      const [idRows, countRows] = await Promise.all([
        db.$queryRaw<Array<{ id: string }>>`
          SELECT p.id ${matching}
          ORDER BY ${ORDER_BY[query.sort]}
          LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}
        `,
        db.$queryRaw<Array<{ total: bigint }>>`SELECT COUNT(*) AS total ${matching}`,
      ]);

      return {
        items: await cardsFor(idRows.map((row) => row.id)),
        page: query.page,
        pageSize: query.pageSize,
        total: Number(countRows[0]?.total ?? 0),
      };
    },

    /** Drafts and archived products answer exactly like products that do not exist. */
    async getProduct(slug: string): Promise<StorefrontProductResponse> {
      const row = await db.product.findFirst({
        where: { slug, status: "ACTIVE" },
        include: {
          category: { include: { parent: true } },
          variants: { where: { isActive: true }, orderBy: { position: "asc" } },
          images: { orderBy: { position: "asc" } },
        },
      });
      if (!row || row.variants.length === 0) throw HttpError.notFound("Product not found");

      const relatedRows = await db.product.findMany({
        where: {
          status: "ACTIVE",
          id: { not: row.id },
          categoryId: row.categoryId,
          variants: { some: { isActive: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: RELATED_LIMIT,
        select: cardSelect,
      });
      const [ratings, bestsellers] = await Promise.all([
        ratingsFor([row.id, ...relatedRows.map((related) => related.id)]),
        bestsellerIds(),
      ]);

      return {
        product: {
          id: row.id,
          slug: row.slug,
          name: row.name,
          description: row.description,
          category: {
            name: row.category.name,
            slug: row.category.slug,
            parent: row.category.parent ? { name: row.category.parent.name, slug: row.category.parent.slug } : null,
          },
          optionName: row.optionName,
          variants: row.variants.map((variant) => ({
            id: variant.id,
            sku: variant.sku,
            optionValue: variant.optionValue,
            priceMinor: variant.priceMinor,
            compareAtPriceMinor: variant.compareAtPriceMinor,
            currency: variant.currency,
            availability: availabilityOf(variant.stockOnHand),
            maxQuantity: Math.max(0, Math.min(variant.stockOnHand, MAX_QUANTITY_PER_ITEM)),
          })),
          images: row.images.map((image) => ({ id: image.id, url: imageUrl(image.storageKey), altText: image.altText })),
          rating: ratings.get(row.id) ?? null,
        },
        related: relatedRows.flatMap((related) => {
          const card = toCard(related, ratings, bestsellers);
          return card ? [card] : [];
        }),
      };
    },
  };
}

export type StorefrontService = ReturnType<typeof createStorefrontService>;
