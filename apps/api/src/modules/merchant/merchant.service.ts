import {
  DELIVERY_OPTIONS,
  PAYMENT_WINDOW_MINUTES,
  minorToDecimalString,
  type CustomerList,
  type CustomerQuery,
  type ReportExport,
  type ReportQuery,
  type SalesReport,
  type StoreInfo,
} from "@commercehub/contracts";
import { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { maskEmail, maskName } from "../identity/demo-viewer";
import { hashPassword, verifyPassword } from "../identity/password";

interface MerchantOptions {
  currency: string;
  timeZone: string;
  paymentMode: StoreInfo["paymentMode"];
}

/**
 * One CSV cell. Quotes are doubled and the cell is quoted when it needs to be. A cell that a
 * spreadsheet would run as a formula (it starts with =, +, - or @) is prefixed with an
 * apostrophe, so a customer cannot plant a formula in a name or an address.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: string[], rows: Array<Array<string | number | null>>): string {
  // A byte-order mark makes Excel read the file as UTF-8, so the naira sign and accents survive.
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function createMerchantService(db: PrismaClient, options: MerchantOptions) {
  const { timeZone } = options;
  const money = (minor: number | bigint) => minorToDecimalString(Number(minor));

  /** Orders whose payment stands, confirmed within the range of calendar days in the store's zone. */
  const paidInRange = (range: ReportQuery) => Prisma.sql`
    p.status = 'SUCCEEDED' AND o.paid_at IS NOT NULL
    AND (o.paid_at AT TIME ZONE ${timeZone})::date BETWEEN ${range.from}::date AND ${range.to}::date
  `;

  return {
    // ---- Customers ----------------------------------------------------------

    /** Registered customers with their paid orders. Sorted by what they have spent, then newest first. */
    async customers(query: CustomerQuery): Promise<CustomerList> {
      const conditions: Prisma.Sql[] = [Prisma.sql`u.role = 'CUSTOMER'`];
      if (query.q) {
        const pattern = `%${query.q.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
        conditions.push(Prisma.sql`(u.name ILIKE ${pattern} ESCAPE '\\' OR u.email ILIKE ${pattern} ESCAPE '\\')`);
      }
      const where = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;

      const [rows, count] = await Promise.all([
        db.$queryRaw<
          Array<{ id: string; name: string; email: string; created_at: Date; paid_orders: bigint; spent: bigint; last_order_at: Date | null }>
        >`
          SELECT u.id, u.name, u.email, u.created_at,
                 COALESCE(s.paid_orders, 0)::bigint AS paid_orders,
                 COALESCE(s.spent, 0)::bigint AS spent,
                 s.last_order_at
          FROM users u
          LEFT JOIN (
            SELECT o.user_id, COUNT(*) AS paid_orders, SUM(o.total_minor) AS spent, MAX(o.created_at) AS last_order_at
            FROM orders o JOIN payments p ON p.order_id = o.id
            WHERE p.status = 'SUCCEEDED' AND o.user_id IS NOT NULL
            GROUP BY o.user_id
          ) s ON s.user_id = u.id
          ${where}
          ORDER BY COALESCE(s.spent, 0) DESC, u.created_at DESC, u.id DESC
          LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}
        `,
        db.$queryRaw<Array<{ total: bigint }>>`SELECT COUNT(*) AS total FROM users u ${where}`,
      ]);

      return {
        items: rows.map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          joinedAt: row.created_at.toISOString(),
          paidOrders: Number(row.paid_orders),
          spentMinor: Number(row.spent),
          lastOrderAt: row.last_order_at?.toISOString() ?? null,
        })),
        page: query.page,
        pageSize: query.pageSize,
        total: Number(count[0]?.total ?? 0),
        currency: options.currency,
      };
    },

    // ---- Reports ------------------------------------------------------------

    async salesReport(range: ReportQuery): Promise<SalesReport> {
      const inRange = paidInRange(range);
      const [totals, byDay, byProduct, byCategory] = await Promise.all([
        db.$queryRaw<Array<{ revenue: bigint; orders: bigint; items: bigint; discount: bigint; delivery: bigint; units: bigint }>>`
          SELECT COALESCE(SUM(o.total_minor), 0)::bigint AS revenue,
                 COUNT(*)::bigint AS orders,
                 COALESCE(SUM(o.subtotal_minor), 0)::bigint AS items,
                 COALESCE(SUM(o.discount_minor), 0)::bigint AS discount,
                 COALESCE(SUM(o.delivery_minor), 0)::bigint AS delivery,
                 COALESCE(SUM((SELECT SUM(i.quantity) FROM order_items i WHERE i.order_id = o.id)), 0)::bigint AS units
          FROM orders o JOIN payments p ON p.order_id = o.id
          WHERE ${inRange}
        `,
        db.$queryRaw<Array<{ day: string; revenue: bigint; orders: bigint }>>`
          SELECT d.day::text AS day, COALESCE(s.revenue, 0)::bigint AS revenue, COALESCE(s.orders, 0)::bigint AS orders
          FROM generate_series(${range.from}::date, ${range.to}::date, interval '1 day') AS d(day)
          LEFT JOIN (
            SELECT (o.paid_at AT TIME ZONE ${timeZone})::date AS day, SUM(o.total_minor) AS revenue, COUNT(*) AS orders
            FROM orders o JOIN payments p ON p.order_id = o.id
            WHERE ${inRange}
            GROUP BY 1
          ) s ON s.day = d.day::date
          ORDER BY d.day
        `,
        db.$queryRaw<Array<{ name: string; units: bigint; revenue: bigint }>>`
          SELECT i.product_name AS name, SUM(i.quantity)::bigint AS units, SUM(i.line_total_minor)::bigint AS revenue
          FROM order_items i JOIN orders o ON o.id = i.order_id JOIN payments p ON p.order_id = o.id
          WHERE ${inRange}
          GROUP BY i.product_name
          ORDER BY revenue DESC, i.product_name ASC
        `,
        db.$queryRaw<Array<{ name: string; units: bigint; revenue: bigint }>>`
          SELECT COALESCE(parent.name, c.name) AS name, SUM(i.quantity)::bigint AS units, SUM(i.line_total_minor)::bigint AS revenue
          FROM order_items i
          JOIN orders o ON o.id = i.order_id
          JOIN payments p ON p.order_id = o.id
          JOIN product_variants v ON v.id = i.variant_id
          JOIN products pr ON pr.id = v.product_id
          JOIN categories c ON c.id = pr.category_id
          LEFT JOIN categories parent ON parent.id = c.parent_id
          WHERE ${inRange}
          GROUP BY 1
          ORDER BY revenue DESC, name ASC
        `,
      ]);

      const total = totals[0];
      return {
        from: range.from,
        to: range.to,
        currency: options.currency,
        timeZone,
        totals: {
          revenueMinor: Number(total?.revenue ?? 0),
          paidOrders: Number(total?.orders ?? 0),
          unitsSold: Number(total?.units ?? 0),
          itemsMinor: Number(total?.items ?? 0),
          discountMinor: Number(total?.discount ?? 0),
          deliveryMinor: Number(total?.delivery ?? 0),
        },
        byDay: byDay.map((row) => ({ date: row.day.slice(0, 10), revenueMinor: Number(row.revenue), paidOrders: Number(row.orders) })),
        byProduct: byProduct.map((row) => ({ productName: row.name, unitsSold: Number(row.units), revenueMinor: Number(row.revenue) })),
        byCategory: byCategory.map((row) => ({ categoryName: row.name, unitsSold: Number(row.units), revenueMinor: Number(row.revenue) })),
      };
    },

    /** A CSV file for download. Amounts are plain decimals in the store currency, with no symbol. */
    async exportCsv(
      kind: ReportExport,
      range: ReportQuery,
      options: { maskPersonal?: boolean } = {},
    ): Promise<{ filename: string; body: string }> {
      const span = `${range.from}_to_${range.to}`;

      if (kind === "inventory") {
        const rows = await db.$queryRaw<
          Array<{ name: string; option_value: string | null; sku: string; stock: number; threshold: number; price: number; active: boolean; status: string }>
        >`
          SELECT p.name, v.option_value, v.sku, v.stock_on_hand AS stock, v.low_stock_threshold AS threshold,
                 v.price_minor AS price, v.is_active AS active, p.status::text AS status
          FROM product_variants v JOIN products p ON p.id = v.product_id
          ORDER BY LOWER(p.name), v.position, v.id
        `;
        return {
          // Stock is a snapshot of now, so the file is named for today rather than for a range.
          filename: "commercehub-inventory.csv",
          body: toCsv(
            ["Product", "Version", "SKU", "In stock", "Low stock level", "Price", "Stock value", "On sale"],
            rows.map((row) => [
              row.name,
              row.option_value,
              row.sku,
              row.stock,
              row.threshold,
              money(row.price),
              money(row.price * row.stock),
              row.active && row.status === "ACTIVE" ? "Yes" : "No",
            ]),
          ),
        };
      }

      if (kind === "products") {
        const report = await this.salesReport(range);
        return {
          filename: `commercehub-sales-by-product_${span}.csv`,
          body: toCsv(
            ["Product", "Units sold", "Item revenue"],
            report.byProduct.map((row) => [row.productName, row.unitsSold, money(row.revenueMinor)]),
          ),
        };
      }

      const orders = await db.$queryRaw<
        Array<{
          reference: string;
          paid_day: string;
          status: string;
          name: string;
          email: string;
          city: string;
          state: string;
          units: bigint;
          subtotal: number;
          discount: number;
          code: string | null;
          delivery: number;
          total: number;
        }>
      >`
        SELECT o.reference, (o.paid_at AT TIME ZONE ${timeZone})::date::text AS paid_day, o.status::text AS status,
               o.shipping_name AS name, o.email, o.shipping_city AS city, o.shipping_state AS state,
               (SELECT COALESCE(SUM(i.quantity), 0) FROM order_items i WHERE i.order_id = o.id)::bigint AS units,
               o.subtotal_minor AS subtotal, o.discount_minor AS discount, o.discount_code AS code,
               o.delivery_minor AS delivery, o.total_minor AS total
        FROM orders o JOIN payments p ON p.order_id = o.id
        WHERE ${paidInRange(range)}
        ORDER BY o.paid_at, o.id
      `;
      return {
        filename: `commercehub-orders_${span}.csv`,
        body: toCsv(
          ["Order", "Paid on", "Status", "Customer", "Email", "City", "State", "Items", "Subtotal", "Discount", "Discount code", "Delivery", "Total"],
          orders.map((row) => [
            row.reference,
            row.paid_day,
            row.status,
            options.maskPersonal ? maskName(row.name) : row.name,
            options.maskPersonal ? maskEmail(row.email) : row.email,
            row.city,
            row.state,
            Number(row.units),
            money(row.subtotal),
            money(row.discount),
            row.code,
            money(row.delivery),
            money(row.total),
          ]),
        ),
      };
    },

    // ---- Settings -----------------------------------------------------------

    storeInfo(): StoreInfo {
      return {
        currency: options.currency,
        timeZone,
        paymentMode: options.paymentMode,
        paymentWindowMinutes: PAYMENT_WINDOW_MINUTES,
        delivery: Object.values(DELIVERY_OPTIONS).map((option) => ({
          label: option.label,
          estimate: option.estimate,
          feeMinor: option.feeMinor,
          freeFromMinor: option.freeFromMinor,
        })),
      };
    },

    async renameAccount(userId: string, name: string) {
      const user = await db.user.update({ where: { id: userId }, data: { name } });
      return { id: user.id, email: user.email, name: user.name, role: user.role };
    },

    /**
     * Changes the password after checking the current one, and signs out every other session
     * of the account, so a password change also ends any session someone else may hold.
     */
    async changePassword(userId: string, keepSessionId: string, currentPassword: string, newPassword: string): Promise<void> {
      const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
      if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) {
        throw HttpError.validation([{ path: "currentPassword", message: "That is not your current password" }]);
      }
      const passwordHash = await hashPassword(newPassword);
      await db.$transaction([
        db.user.update({ where: { id: userId }, data: { passwordHash } }),
        db.session.deleteMany({ where: { userId, id: { not: keepSessionId } } }),
      ]);
    },
  };
}

export type MerchantService = ReturnType<typeof createMerchantService>;
