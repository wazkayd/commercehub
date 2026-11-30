import { createHash, randomBytes } from "node:crypto";
import {
  MAX_QUANTITY_PER_ITEM,
  type AddCartItem,
  type Cart,
  type CartLine,
  type CartLineStatus,
} from "@commercehub/contracts";
import type { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { isUniqueViolation } from "../../lib/prisma-errors";

/** Who a cart belongs to: a signed-in user, or an anonymous browser holding a cookie token. */
export type CartOwner = { kind: "user"; userId: string } | { kind: "guest"; token: string };

interface CartServiceOptions {
  currency: string;
  mediaBaseUrl: string;
}

const cartInclude = {
  items: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      variant: {
        include: {
          product: {
            include: { images: { orderBy: { position: "asc" }, take: 1 } },
          },
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

type CartRow = Prisma.CartGetPayload<{ include: typeof cartInclude }>;
type ItemRow = CartRow["items"][number];
type Tx = Prisma.TransactionClient;

export function hashCartToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function ownerWhere(owner: CartOwner): Prisma.CartWhereUniqueInput {
  return owner.kind === "user" ? { userId: owner.userId } : { tokenHash: hashCartToken(owner.token) };
}

/** How many of this variant can be bought right now. */
function availableQuantity(variant: { isActive: boolean; stockOnHand: number; product: { status: string } }): number {
  const sellable = variant.isActive && variant.product.status === "ACTIVE";
  return sellable ? Math.max(0, Math.min(variant.stockOnHand, MAX_QUANTITY_PER_ITEM)) : 0;
}

function statusOf(item: ItemRow, available: number): CartLineStatus {
  if (!item.variant.isActive || item.variant.product.status !== "ACTIVE") return "unavailable";
  if (available === 0) return "out_of_stock";
  return item.quantity > available ? "insufficient_stock" : "ok";
}

export function createCartService(db: PrismaClient, options: CartServiceOptions) {
  function toLine(item: ItemRow): CartLine {
    const { variant } = item;
    const available = availableQuantity(variant);
    const image = variant.product.images[0];
    return {
      id: item.id,
      variantId: variant.id,
      productName: variant.product.name,
      productSlug: variant.product.slug,
      optionName: variant.product.optionName,
      optionValue: variant.optionValue,
      sku: variant.sku,
      image: image ? { url: `${options.mediaBaseUrl}/${image.storageKey}`, altText: image.altText } : null,
      unitPriceMinor: variant.priceMinor,
      compareAtPriceMinor: variant.compareAtPriceMinor,
      quantity: item.quantity,
      availableQuantity: available,
      lineTotalMinor: variant.priceMinor * Math.min(item.quantity, available),
      status: statusOf(item, available),
      priceChangedFromMinor: item.seenPriceMinor === variant.priceMinor ? null : item.seenPriceMinor,
    };
  }

  function toCart(row: CartRow | null): Cart {
    const items = (row?.items ?? []).map(toLine);
    return {
      items,
      itemCount: items.reduce((sum, line) => sum + line.quantity, 0),
      subtotalMinor: items.reduce((sum, line) => sum + line.lineTotalMinor, 0),
      currency: options.currency,
      needsReview: items.some((line) => line.status !== "ok" || line.priceChangedFromMinor !== null),
    };
  }

  async function load(owner: CartOwner | null): Promise<CartRow | null> {
    if (!owner) return null;
    return db.cart.findUnique({ where: ownerWhere(owner), include: cartInclude });
  }

  /** Finds a line only within the caller's own cart, so one visitor cannot touch another's items. */
  async function findOwnItem(tx: Tx, owner: CartOwner | null, itemId: string) {
    if (!owner) throw HttpError.notFound("Cart item not found");
    const item = await tx.cartItem.findFirst({
      where: { id: itemId, cart: ownerWhere(owner) },
      include: { variant: { include: { product: true } } },
    });
    if (!item) throw HttpError.notFound("Cart item not found");
    return item;
  }

  function assertQuantityAvailable(requested: number, available: number): void {
    if (available === 0) throw new HttpError("CONFLICT", "This item is out of stock");
    if (requested > available) {
      throw new HttpError(
        "CONFLICT",
        available >= MAX_QUANTITY_PER_ITEM
          ? `You can order at most ${MAX_QUANTITY_PER_ITEM} of one item`
          : `Only ${available} available`,
      );
    }
  }

  return {
    async get(owner: CartOwner | null): Promise<Cart> {
      return toCart(await load(owner));
    },

    /**
     * Adds to the cart, creating it on first use. Returns `guestToken` when a new anonymous
     * cart was created, so the caller can set the cookie.
     */
    async addItem(owner: CartOwner | null, input: AddCartItem): Promise<{ cart: Cart; guestToken?: string }> {
      const variant = await db.productVariant.findUnique({
        where: { id: input.variantId },
        include: { product: { select: { status: true } } },
      });
      if (!variant || !variant.isActive || variant.product.status !== "ACTIVE") {
        throw HttpError.notFound("This product is no longer available");
      }
      const available = availableQuantity(variant);

      let guestToken: string | undefined;
      let effectiveOwner = owner;
      if (!effectiveOwner) {
        guestToken = randomBytes(32).toString("base64url");
        effectiveOwner = { kind: "guest", token: guestToken };
      }
      const target = effectiveOwner;

      const run = () =>
        db.$transaction(async (tx) => {
          const cart = await tx.cart.upsert({
            where: ownerWhere(target),
            create: target.kind === "user" ? { userId: target.userId } : { tokenHash: hashCartToken(target.token) },
            update: { updatedAt: new Date() },
          });
          // The price comes from the catalogue row read above, never from the request.
          const item = await tx.cartItem.upsert({
            where: { cartId_variantId: { cartId: cart.id, variantId: variant.id } },
            create: { cartId: cart.id, variantId: variant.id, quantity: input.quantity, seenPriceMinor: variant.priceMinor },
            update: { quantity: { increment: input.quantity }, seenPriceMinor: variant.priceMinor },
          });
          // Checked after the write, inside the transaction: two simultaneous adds queue on the
          // same row, so the second sees the first's quantity and cannot slip past the limit.
          assertQuantityAvailable(item.quantity, available);
        });

      try {
        await run();
      } catch (error) {
        // Two first-ever adds for one owner can race to create the cart; the loser retries once.
        if (!isUniqueViolation(error)) throw error;
        await run();
      }
      return { cart: toCart(await load(target)), guestToken };
    },

    async setQuantity(owner: CartOwner | null, itemId: string, quantity: number): Promise<Cart> {
      await db.$transaction(async (tx) => {
        const item = await findOwnItem(tx, owner, itemId);
        const available = availableQuantity(item.variant);
        if (!item.variant.isActive || item.variant.product.status !== "ACTIVE") {
          throw new HttpError("CONFLICT", "This product is no longer available. Remove it from your cart.");
        }
        assertQuantityAvailable(quantity, available);
        await tx.cartItem.update({
          where: { id: item.id },
          data: { quantity, seenPriceMinor: item.variant.priceMinor },
        });
      });
      return toCart(await load(owner));
    },

    async removeItem(owner: CartOwner | null, itemId: string): Promise<Cart> {
      await db.$transaction(async (tx) => {
        const item = await findOwnItem(tx, owner, itemId);
        await tx.cartItem.delete({ where: { id: item.id } });
      });
      return toCart(await load(owner));
    },

    /**
     * Brings the cart in line with the catalogue after the customer has been shown what changed:
     * drops lines that cannot be bought, lowers quantities to what is available, and records
     * the current prices as seen.
     */
    async acceptChanges(owner: CartOwner | null): Promise<Cart> {
      const row = await load(owner);
      if (row) {
        await db.$transaction(async (tx) => {
          for (const item of row.items) {
            const available = availableQuantity(item.variant);
            if (available === 0) {
              await tx.cartItem.delete({ where: { id: item.id } });
            } else {
              await tx.cartItem.update({
                where: { id: item.id },
                data: { quantity: Math.min(item.quantity, available), seenPriceMinor: item.variant.priceMinor },
              });
            }
          }
        });
      }
      return toCart(await load(owner));
    },

    /**
     * Called when a visitor signs in: moves the anonymous cart's lines into the user's cart,
     * adding quantities for items in both (capped at the per-item limit), then deletes the
     * anonymous cart. Stock is not checked here; the cart view reports any shortfall.
     */
    async mergeGuestCart(guestToken: string, userId: string): Promise<void> {
      await db.$transaction(async (tx) => {
        const guest = await tx.cart.findUnique({
          where: { tokenHash: hashCartToken(guestToken) },
          include: { items: true },
        });
        if (!guest) return;

        if (guest.items.length > 0) {
          const userCart = await tx.cart.upsert({
            where: { userId },
            create: { userId },
            update: { updatedAt: new Date() },
            include: { items: true },
          });
          const existing = new Map(userCart.items.map((item) => [item.variantId, item]));

          for (const item of guest.items) {
            const current = existing.get(item.variantId);
            if (current) {
              await tx.cartItem.update({
                where: { id: current.id },
                data: { quantity: Math.min(current.quantity + item.quantity, MAX_QUANTITY_PER_ITEM) },
              });
            } else {
              await tx.cartItem.create({
                data: {
                  cartId: userCart.id,
                  variantId: item.variantId,
                  quantity: item.quantity,
                  seenPriceMinor: item.seenPriceMinor,
                },
              });
            }
          }
        }
        await tx.cart.delete({ where: { id: guest.id } });
      });
    },
  };
}

export type CartService = ReturnType<typeof createCartService>;
