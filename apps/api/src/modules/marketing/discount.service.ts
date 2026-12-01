import {
  computeDiscountMinor,
  formatMoney,
  type Discount,
  type DiscountInput,
  type DiscountState,
} from "@commercehub/contracts";
import type { DiscountCode, Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { isUniqueViolation } from "../../lib/prisma-errors";

interface DiscountOptions {
  currency: string;
  now?: () => Date;
}

type Tx = Prisma.TransactionClient;

export interface EvaluatedDiscount {
  id: string;
  code: string;
  type: DiscountCode["type"];
  value: number;
  discountMinor: number;
}

function stateOf(row: DiscountCode, at: Date): DiscountState {
  if (!row.isActive) return "paused";
  if (row.endsAt && row.endsAt.getTime() <= at.getTime()) return "expired";
  if (row.usageLimit !== null && row.timesUsed >= row.usageLimit) return "used_up";
  if (row.startsAt && row.startsAt.getTime() > at.getTime()) return "scheduled";
  return "active";
}

/** A refusal the customer sees beside the code field. */
function refuse(message: string): never {
  throw HttpError.validation([{ path: "discountCode", message }]);
}

export function createDiscountService(db: PrismaClient, options: DiscountOptions) {
  const now = options.now ?? (() => new Date());

  function toDiscount(row: DiscountCode): Discount {
    return {
      id: row.id,
      code: row.code,
      description: row.description,
      type: row.type,
      value: row.value,
      minSubtotalMinor: row.minSubtotalMinor,
      startsAt: row.startsAt?.toISOString() ?? null,
      endsAt: row.endsAt?.toISOString() ?? null,
      usageLimit: row.usageLimit,
      timesUsed: row.timesUsed,
      isActive: row.isActive,
      state: stateOf(row, now()),
      createdAt: row.createdAt.toISOString(),
    };
  }

  const dataOf = (input: DiscountInput) => ({
    code: input.code,
    description: input.description || null,
    type: input.type,
    value: input.value,
    minSubtotalMinor: input.minSubtotalMinor,
    startsAt: input.startsAt ? new Date(input.startsAt) : null,
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
    usageLimit: input.usageLimit,
    isActive: input.isActive,
  });

  const duplicate = () => HttpError.validation([{ path: "code", message: "Another discount already uses this code" }]);

  return {
    async list(): Promise<Discount[]> {
      const rows = await db.discountCode.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      return rows.map(toDiscount);
    },

    async create(input: DiscountInput): Promise<Discount> {
      try {
        return toDiscount(await db.discountCode.create({ data: dataOf(input) }));
      } catch (error) {
        if (isUniqueViolation(error)) throw duplicate();
        throw error;
      }
    },

    async update(id: string, input: DiscountInput): Promise<Discount> {
      const existing = await db.discountCode.findUnique({ where: { id } });
      if (!existing) throw HttpError.notFound("Discount not found");
      if (input.usageLimit !== null && input.usageLimit < existing.timesUsed) {
        throw HttpError.validation([
          { path: "usageLimit", message: `This code has already been used ${existing.timesUsed} times; the limit cannot be lower` },
        ]);
      }
      try {
        return toDiscount(await db.discountCode.update({ where: { id }, data: dataOf(input) }));
      } catch (error) {
        if (isUniqueViolation(error)) throw duplicate();
        throw error;
      }
    },

    /** Orders that used the code keep its text and the amount taken off; only the link is cleared. */
    async remove(id: string): Promise<void> {
      const removed = await db.discountCode.deleteMany({ where: { id } });
      if (removed.count === 0) throw HttpError.notFound("Discount not found");
    },

    /**
     * Decides whether a code applies to a subtotal, and by how much. Every refusal is a
     * validation error on the code field, worded for the customer. A code that does not
     * exist and one that is switched off get the same answer.
     */
    async evaluate(rawCode: string, subtotalMinor: number): Promise<EvaluatedDiscount> {
      const code = rawCode.trim().toUpperCase();
      const row = code ? await db.discountCode.findUnique({ where: { code } }) : null;
      if (!row) refuse("That code is not valid.");

      const state = stateOf(row, now());
      if (state === "paused") refuse("That code is not valid.");
      if (state === "scheduled") refuse("That code is not active yet.");
      if (state === "expired") refuse("That code has expired.");
      if (state === "used_up") refuse("That code has reached its usage limit.");
      if (subtotalMinor < row.minSubtotalMinor) {
        refuse(`Spend ${formatMoney(row.minSubtotalMinor, options.currency)} or more to use this code.`);
      }
      const discountMinor = computeDiscountMinor(row.type, row.value, subtotalMinor);
      if (discountMinor <= 0) refuse("That code cannot be applied to this order.");

      return { id: row.id, code: row.code, type: row.type, value: row.value, discountMinor };
    },

    /**
     * Takes one use of a code inside the caller's transaction. A single conditional UPDATE
     * decides it, so two orders racing for the last use cannot both get it. The conditions
     * repeat what `evaluate` checked, because time has passed since then.
     */
    async claim(tx: Tx, id: string): Promise<boolean> {
      const at = now();
      const claimed = await tx.$executeRaw`
        UPDATE discount_codes
        SET times_used = times_used + 1, updated_at = ${at}
        WHERE id = ${id}::uuid
          AND is_active
          AND (usage_limit IS NULL OR times_used < usage_limit)
          AND (starts_at IS NULL OR starts_at <= ${at})
          AND (ends_at IS NULL OR ends_at > ${at})
      `;
      return claimed === 1;
    },

    /** Takes a use again for an order that is being honoured late, limit permitting. Never blocks the order. */
    async reclaim(tx: Tx, id: string): Promise<void> {
      await tx.$executeRaw`
        UPDATE discount_codes
        SET times_used = times_used + 1, updated_at = ${now()}
        WHERE id = ${id}::uuid AND (usage_limit IS NULL OR times_used < usage_limit)
      `;
    },

    /** Gives a use back when the order that held it is abandoned. */
    async release(tx: Tx, id: string): Promise<void> {
      await tx.$executeRaw`
        UPDATE discount_codes SET times_used = times_used - 1, updated_at = ${now()}
        WHERE id = ${id}::uuid AND times_used > 0
      `;
    },
  };
}

export type DiscountService = ReturnType<typeof createDiscountService>;
