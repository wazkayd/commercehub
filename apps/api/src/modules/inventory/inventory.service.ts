import type { InventoryItem, InventoryMovement, InventoryQuery, InventoryReason, StockAdjustment } from "@commercehub/contracts";
import { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";

const itemInclude = {
  product: {
    select: {
      id: true,
      name: true,
      status: true,
      images: { orderBy: { position: "asc" }, take: 1, select: { storageKey: true } },
    },
  },
} satisfies Prisma.ProductVariantInclude;
type VariantRow = Prisma.ProductVariantGetPayload<{ include: typeof itemInclude }>;

function buildItem(row: VariantRow, mediaBaseUrl: string): InventoryItem {
  const image = row.product.images[0];
  return {
    variantId: row.id,
    productId: row.product.id,
    productName: row.product.name,
    optionValue: row.optionValue,
    sku: row.sku,
    stockOnHand: row.stockOnHand,
    lowStockThreshold: row.lowStockThreshold,
    isLow: row.stockOnHand <= row.lowStockThreshold,
    isSellable: row.isActive && row.product.status === "ACTIVE",
    imageUrl: image ? `${mediaBaseUrl}/${image.storageKey}` : null,
  };
}

interface MovementRow {
  id: string;
  quantity_delta: number;
  balance_after: bigint;
  reason: InventoryReason;
  note: string | null;
  actor_name: string | null;
  order_reference: string | null;
  created_at: Date;
}

export function createInventoryService(db: PrismaClient, options: { mediaBaseUrl: string }) {
  const toItem = (row: VariantRow) => buildItem(row, options.mediaBaseUrl);

  async function findItem(variantId: string): Promise<InventoryItem> {
    const row = await db.productVariant.findUnique({ where: { id: variantId }, include: itemInclude });
    if (!row) throw HttpError.notFound("Stock item not found");
    return toItem(row);
  }

  return {
    async list(query: InventoryQuery) {
      const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
      if (query.q) {
        const pattern = `%${query.q.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
        conditions.push(Prisma.sql`(p.name ILIKE ${pattern} ESCAPE '\\' OR v.sku ILIKE ${pattern} ESCAPE '\\')`);
      }
      // Comparing two columns is beyond Prisma's filter syntax, hence the raw query for ids.
      if (query.lowStock) conditions.push(Prisma.sql`v.stock_on_hand <= v.low_stock_threshold AND v.is_active`);

      const matching = Prisma.sql`
        FROM product_variants v JOIN products p ON p.id = v.product_id
        WHERE ${Prisma.join(conditions, " AND ")}
      `;
      const [idRows, countRows] = await Promise.all([
        db.$queryRaw<Array<{ id: string }>>`
          SELECT v.id ${matching}
          ORDER BY v.is_active DESC, LOWER(p.name) ASC, v.position ASC, v.id ASC
          LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}
        `,
        db.$queryRaw<Array<{ total: bigint }>>`SELECT COUNT(*) AS total ${matching}`,
      ]);

      const ids = idRows.map((row) => row.id);
      const rows = await db.productVariant.findMany({ where: { id: { in: ids } }, include: itemInclude });
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        items: ids.flatMap((id) => (byId.has(id) ? [toItem(byId.get(id)!)] : [])),
        page: query.page,
        pageSize: query.pageSize,
        total: Number(countRows[0]?.total ?? 0),
      };
    },

    /**
     * Changes stock by hand. The stock change and its ledger entry are written in one
     * transaction, and a removal is a conditional update, so it cannot take stock below zero
     * even if an order reserves units at the same moment.
     */
    async adjust(input: StockAdjustment, actorId: string): Promise<InventoryItem> {
      await db.$transaction(async (tx) => {
        const changed = await tx.productVariant.updateMany({
          where: {
            id: input.variantId,
            ...(input.quantityDelta < 0 ? { stockOnHand: { gte: -input.quantityDelta } } : {}),
          },
          data: { stockOnHand: { increment: input.quantityDelta } },
        });
        if (changed.count !== 1) {
          const exists = await tx.productVariant.findUnique({ where: { id: input.variantId }, select: { stockOnHand: true } });
          if (!exists) throw HttpError.notFound("Stock item not found");
          throw HttpError.validation([
            { path: "quantityDelta", message: `Only ${exists.stockOnHand} in stock; you cannot remove ${-input.quantityDelta}` },
          ]);
        }
        await tx.inventoryMovement.create({
          data: {
            variantId: input.variantId,
            quantityDelta: input.quantityDelta,
            reason: input.reason,
            note: input.note,
            actorId,
          },
        });
      });
      return findItem(input.variantId);
    },

    async setThreshold(variantId: string, lowStockThreshold: number): Promise<InventoryItem> {
      const changed = await db.productVariant.updateMany({ where: { id: variantId }, data: { lowStockThreshold } });
      if (changed.count !== 1) throw HttpError.notFound("Stock item not found");
      return findItem(variantId);
    },

    /** The ledger for one item, newest first, with the stock level after each entry. */
    async history(variantId: string, page: number, pageSize: number) {
      const item = await findItem(variantId);
      // The running balance is derived from the ledger itself with a window function, so it
      // can never disagree with the entries it summarises.
      const [rows, total] = await Promise.all([
        db.$queryRaw<MovementRow[]>`
          SELECT m.id, m.quantity_delta, m.reason, m.note, m.created_at,
                 SUM(m.quantity_delta) OVER (ORDER BY m.created_at, m.id) AS balance_after,
                 u.name AS actor_name, o.reference AS order_reference
          FROM inventory_movements m
          LEFT JOIN users u ON u.id = m.actor_id
          LEFT JOIN orders o ON o.id = m.order_id
          WHERE m.variant_id = ${variantId}::uuid
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
        `,
        db.inventoryMovement.count({ where: { variantId } }),
      ]);

      const movements: InventoryMovement[] = rows.map((row) => ({
        id: row.id,
        quantityDelta: row.quantity_delta,
        balanceAfter: Number(row.balance_after),
        reason: row.reason,
        note: row.note,
        actorName: row.actor_name,
        orderReference: row.order_reference,
        at: row.created_at.toISOString(),
      }));
      return { item, movements: { items: movements, page, pageSize, total } };
    },
  };
}

export type InventoryService = ReturnType<typeof createInventoryService>;
