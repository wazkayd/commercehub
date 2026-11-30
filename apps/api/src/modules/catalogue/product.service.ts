import { randomUUID } from "node:crypto";
import {
  MAX_IMAGES_PER_PRODUCT,
  type AdminProduct,
  type AdminProductList,
  type AdminProductQuery,
  type ProductImage,
  type ProductInput,
} from "@commercehub/contracts";
import type { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { isUniqueViolation } from "../../lib/prisma-errors";
import { detectImageType, type ImageStorage } from "./image-storage";
import { generateUniqueSlug, slugConflict } from "./slug";

const productDetail = {
  category: { select: { id: true, name: true } },
  variants: { orderBy: [{ isActive: "desc" }, { position: "asc" }] },
  images: { orderBy: { position: "asc" } },
} satisfies Prisma.ProductInclude;

type ProductDetailRow = Prisma.ProductGetPayload<{ include: typeof productDetail }>;

interface ProductServiceOptions {
  currency: string;
  /** Prefix that turns a storage key into a URL the browser can load, e.g. `/api/media`. */
  mediaBaseUrl: string;
  storage: ImageStorage;
}

export function createProductService(db: PrismaClient, options: ProductServiceOptions) {
  const imageUrl = (storageKey: string) => `${options.mediaBaseUrl}/${storageKey}`;

  function toImage(image: { id: string; storageKey: string; altText: string; position: number }): ProductImage {
    return { id: image.id, url: imageUrl(image.storageKey), altText: image.altText, position: image.position };
  }

  function toAdminProduct(row: ProductDetailRow): AdminProduct {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      status: row.status,
      category: row.category,
      optionName: row.optionName,
      variants: row.variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        optionValue: variant.optionValue,
        priceMinor: variant.priceMinor,
        compareAtPriceMinor: variant.compareAtPriceMinor,
        currency: variant.currency,
        stockOnHand: variant.stockOnHand,
        isActive: variant.isActive,
      })),
      images: row.images.map(toImage),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function assertCategoryExists(categoryId: string): Promise<void> {
    const category = await db.category.findUnique({ where: { id: categoryId }, select: { id: true } });
    if (!category) throw HttpError.validation([{ path: "categoryId", message: "This category no longer exists" }]);
  }

  /** Reports SKU clashes against the right row of the form, before the database has to refuse. */
  async function assertSkusFree(input: ProductInput, productId?: string): Promise<void> {
    const taken = await db.productVariant.findMany({
      where: {
        sku: { in: input.variants.map((variant) => variant.sku) },
        // A variant keeping its own SKU is not a clash.
        NOT: { id: { in: input.variants.flatMap((variant) => (variant.id ? [variant.id] : [])) } },
      },
      select: { sku: true, productId: true },
    });
    if (taken.length === 0) return;

    const takenSkus = new Map(taken.map((variant) => [variant.sku, variant.productId]));
    throw HttpError.validation(
      input.variants.flatMap((variant, index) => {
        const owner = takenSkus.get(variant.sku);
        if (!owner) return [];
        const where = owner === productId ? "a retired variant of this product" : "another product";
        return [{ path: `variants.${index}.sku`, message: `This SKU is already used by ${where}` }];
      }),
    );
  }

  async function findOrThrow(id: string): Promise<ProductDetailRow> {
    const row = await db.product.findUnique({ where: { id }, include: productDetail });
    if (!row) throw HttpError.notFound("Product not found");
    return row;
  }

  return {
    async list(query: AdminProductQuery): Promise<AdminProductList> {
      const where: Prisma.ProductWhereInput = {};
      if (query.status) where.status = query.status;
      if (query.categoryId) {
        // Filtering by a parent category includes its sub-categories.
        where.category = { OR: [{ id: query.categoryId }, { parentId: query.categoryId }] };
      }
      if (query.q) {
        where.OR = [
          { name: { contains: query.q, mode: "insensitive" } },
          { variants: { some: { sku: { contains: query.q.toUpperCase() } } } },
        ];
      }

      const [rows, total] = await db.$transaction([
        db.product.findMany({
          where,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: {
            category: { select: { name: true } },
            variants: { where: { isActive: true }, select: { priceMinor: true, stockOnHand: true } },
            images: { orderBy: { position: "asc" }, take: 1, select: { storageKey: true } },
          },
        }),
        db.product.count({ where }),
      ]);

      return {
        items: rows.map((row) => {
          const prices = row.variants.map((variant) => variant.priceMinor);
          return {
            id: row.id,
            name: row.name,
            slug: row.slug,
            status: row.status,
            categoryName: row.category.name,
            imageUrl: row.images[0] ? imageUrl(row.images[0].storageKey) : null,
            minPriceMinor: prices.length ? Math.min(...prices) : null,
            maxPriceMinor: prices.length ? Math.max(...prices) : null,
            currency: options.currency,
            totalStock: row.variants.reduce((sum, variant) => sum + variant.stockOnHand, 0),
            variantCount: row.variants.length,
          };
        }),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    },

    async get(id: string): Promise<AdminProduct> {
      return toAdminProduct(await findOrThrow(id));
    },

    async create(input: ProductInput, actorId: string): Promise<AdminProduct> {
      await assertCategoryExists(input.categoryId);
      await assertSkusFree(input);
      const slug =
        input.slug ??
        (await generateUniqueSlug(input.name, async (candidate) =>
          Boolean(await db.product.findUnique({ where: { slug: candidate }, select: { id: true } })),
        ));

      try {
        // One transaction: a product never exists without its variants, and opening stock
        // never exists without the ledger entry that explains it.
        const id = await db.$transaction(async (tx) => {
          const product = await tx.product.create({
            data: {
              name: input.name,
              slug,
              description: input.description,
              status: input.status,
              categoryId: input.categoryId,
              optionName: input.optionName,
            },
          });

          for (const [position, variant] of input.variants.entries()) {
            const created = await tx.productVariant.create({
              data: {
                productId: product.id,
                sku: variant.sku,
                optionValue: variant.optionValue,
                priceMinor: variant.priceMinor,
                compareAtPriceMinor: variant.compareAtPriceMinor,
                currency: options.currency,
                stockOnHand: variant.initialStock,
                position,
              },
            });
            if (variant.initialStock > 0) {
              await tx.inventoryMovement.create({
                data: { variantId: created.id, quantityDelta: variant.initialStock, reason: "INITIAL", actorId },
              });
            }
          }
          return product.id;
        });
        return toAdminProduct(await findOrThrow(id));
      } catch (error) {
        if (isUniqueViolation(error)) throw uniqueConflict(error);
        throw error;
      }
    },

    /**
     * Replaces the product's details and reconciles its variants:
     *   - a variant with an id is updated (its stock is left alone);
     *   - a variant without an id is created, with opening stock;
     *   - an existing variant missing from the request is retired, not deleted.
     */
    async update(id: string, input: ProductInput, actorId: string): Promise<AdminProduct> {
      const existing = await findOrThrow(id);
      await assertCategoryExists(input.categoryId);

      const ownVariantIds = new Set(existing.variants.map((variant) => variant.id));
      const foreign = input.variants.findIndex((variant) => variant.id && !ownVariantIds.has(variant.id));
      if (foreign !== -1) {
        throw HttpError.validation([{ path: `variants.${foreign}.id`, message: "This variant does not belong to the product" }]);
      }
      await assertSkusFree(input, id);

      const keptIds = new Set(input.variants.flatMap((variant) => (variant.id ? [variant.id] : [])));

      try {
        await db.$transaction(async (tx) => {
          await tx.product.update({
            where: { id },
            data: {
              name: input.name,
              ...(input.slug ? { slug: input.slug } : {}),
              description: input.description,
              status: input.status,
              categoryId: input.categoryId,
              optionName: input.optionName,
            },
          });

          await tx.productVariant.updateMany({
            where: { productId: id, id: { notIn: [...keptIds] } },
            data: { isActive: false },
          });

          for (const [position, variant] of input.variants.entries()) {
            const data = {
              sku: variant.sku,
              optionValue: variant.optionValue,
              priceMinor: variant.priceMinor,
              compareAtPriceMinor: variant.compareAtPriceMinor,
              position,
              isActive: true,
            };
            if (variant.id) {
              await tx.productVariant.update({ where: { id: variant.id }, data });
              continue;
            }
            const created = await tx.productVariant.create({
              data: { ...data, productId: id, currency: options.currency, stockOnHand: variant.initialStock },
            });
            if (variant.initialStock > 0) {
              await tx.inventoryMovement.create({
                data: { variantId: created.id, quantityDelta: variant.initialStock, reason: "INITIAL", actorId },
              });
            }
          }
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw uniqueConflict(error);
        throw error;
      }
      return toAdminProduct(await findOrThrow(id));
    },

    // ---- Images -----------------------------------------------------------

    async addImage(productId: string, file: { bytes: Buffer }, altText: string): Promise<ProductImage> {
      const detected = detectImageType(file.bytes);
      if (!detected) {
        throw HttpError.validation([{ path: "file", message: "Upload a JPEG, PNG or WebP image" }]);
      }

      const product = await db.product.findUnique({
        where: { id: productId },
        select: { _count: { select: { images: true } } },
      });
      if (!product) throw HttpError.notFound("Product not found");
      if (product._count.images >= MAX_IMAGES_PER_PRODUCT) {
        throw new HttpError("CONFLICT", `A product can have at most ${MAX_IMAGES_PER_PRODUCT} images. Remove one first.`);
      }

      // The stored name is random: nothing from the uploaded filename reaches the disk or a URL.
      const storageKey = `products/${productId}/${randomUUID()}.${detected.extension}`;
      await options.storage.put(storageKey, file.bytes);
      try {
        const image = await db.productImage.create({
          data: { productId, storageKey, altText, position: product._count.images },
        });
        return toImage(image);
      } catch (error) {
        // Do not leave an orphaned file behind if the record could not be saved.
        await options.storage.delete(storageKey).catch(() => undefined);
        throw error;
      }
    },

    async updateImage(productId: string, imageId: string, altText: string): Promise<ProductImage> {
      const result = await db.productImage.updateManyAndReturn({ where: { id: imageId, productId }, data: { altText } });
      const image = result[0];
      if (!image) throw HttpError.notFound("Image not found");
      return toImage(image);
    },

    async removeImage(productId: string, imageId: string): Promise<void> {
      const image = await db.productImage.findFirst({ where: { id: imageId, productId } });
      if (!image) throw HttpError.notFound("Image not found");

      await db.$transaction([
        db.productImage.delete({ where: { id: image.id } }),
        // Close the gap so positions stay 0..n-1.
        db.productImage.updateMany({
          where: { productId, position: { gt: image.position } },
          data: { position: { decrement: 1 } },
        }),
      ]);
      // The record is the source of truth; a failed file delete only leaves an unreferenced file.
      await options.storage.delete(image.storageKey).catch(() => undefined);
    },

    /** `imageIds` must list every image of the product exactly once, in the new order. */
    async reorderImages(productId: string, imageIds: string[]): Promise<ProductImage[]> {
      const images = await db.productImage.findMany({ where: { productId }, select: { id: true } });
      const current = new Set(images.map((image) => image.id));
      const sameSet = imageIds.length === current.size && new Set(imageIds).size === current.size && imageIds.every((id) => current.has(id));
      if (!sameSet) {
        throw HttpError.validation([{ path: "imageIds", message: "List every image of this product exactly once" }]);
      }

      await db.$transaction(
        imageIds.map((id, position) => db.productImage.update({ where: { id }, data: { position } })),
      );
      const reordered = await db.productImage.findMany({ where: { productId }, orderBy: { position: "asc" } });
      return reordered.map(toImage);
    },
  };
}

/** Translates a unique-index violation that slipped past the pre-checks (a concurrent write). */
function uniqueConflict(error: unknown): HttpError {
  const target = JSON.stringify((error as { meta?: unknown }).meta ?? "");
  if (target.includes("slug")) return slugConflict();
  return new HttpError("CONFLICT", "One of these SKUs was just taken by another product. Check them and try again.");
}

export type ProductService = ReturnType<typeof createProductService>;
