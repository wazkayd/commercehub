import { randomBytes } from "node:crypto";
import type { AdminOrder, AdminOrderSummary, Customer, User } from "@commercehub/contracts";
import type { Request, RequestHandler } from "express";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { hashPassword } from "./password";

/**
 * The demo viewer: a shared, password-less account that lets a visitor look around the
 * merchant workspace on a public showcase. It can read every workspace page, change
 * nothing anywhere, and sees customers' personal details only in masked form.
 */
export const DEMO_VIEWER_EMAIL = "demo.viewer@commercehub.test";
export const DEMO_VIEWER_NAME = "Demo Viewer";
export const DEMO_READ_ONLY_MESSAGE = "You are in the read-only merchant demo, so changes are switched off. Sign out to shop or to use your own account.";

export function isDemoViewer(req: Request): boolean {
  return req.auth?.user.role === "DEMO_VIEWER";
}

/** Creates the demo account on first use. Its password is random and discarded: nobody can sign in with it. */
export async function findOrCreateDemoViewer(db: PrismaClient): Promise<User> {
  const select = { id: true, email: true, name: true, role: true } as const;
  const existing = await db.user.findUnique({ where: { email: DEMO_VIEWER_EMAIL }, select });
  // An account someone registered under this address is never promoted into the demo role.
  if (existing) {
    if (existing.role !== "DEMO_VIEWER") throw HttpError.notFound();
    return existing;
  }
  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  return db.user.upsert({
    where: { email: DEMO_VIEWER_EMAIL },
    create: { email: DEMO_VIEWER_EMAIL, name: DEMO_VIEWER_NAME, role: "DEMO_VIEWER", passwordHash },
    update: {},
    select,
  });
}

/** What a demo viewer may still send that is not a plain read: leaving, or signing in as someone else. */
const ALLOWED_WRITES = new Set(["/auth/logout", "/auth/login", "/auth/register", "/auth/demo", "/visits"]);

/**
 * Makes the demo account read-only across the whole API, not only the workspace: it is
 * shared by every visitor, so a cart, order or review made with it would be seen by the next.
 */
export const refuseDemoWrites: RequestHandler = (req, _res, next) => {
  const isRead = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
  if (isDemoViewer(req) && !isRead && !ALLOWED_WRITES.has(req.path)) {
    throw new HttpError("FORBIDDEN", DEMO_READ_ONLY_MESSAGE);
  }
  next();
};

// ---- Masking ----------------------------------------------------------------
// Real visitors try the checkout on a public demo, sometimes with their own details.
// The demo viewer sees enough to understand each screen, never enough to identify anyone.

const DOT = "•";

export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return DOT.repeat(5);
  return `${email[0]}${DOT.repeat(4)}${email.slice(at)}`;
}

/** "Ada Obi" becomes "Ada O." */
export function maskName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return DOT.repeat(3);
  const [first, ...rest] = parts;
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first!;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return `${DOT.repeat(4)} ${DOT.repeat(3)} ${digits.slice(-2).padStart(2, DOT)}`;
}

const HIDDEN = "Hidden in the demo";

export function maskOrderSummary<Row extends AdminOrderSummary>(row: Row): Row {
  return { ...row, email: maskEmail(row.email), customerName: maskName(row.customerName) };
}

export function maskOrder(order: AdminOrder): AdminOrder {
  return {
    ...order,
    email: maskEmail(order.email),
    shipping: {
      ...order.shipping,
      name: maskName(order.shipping.name),
      phone: maskPhone(order.shipping.phone),
      line1: HIDDEN,
      line2: order.shipping.line2 === null ? null : HIDDEN,
    },
  };
}

export function maskCustomer(customer: Customer): Customer {
  return { ...customer, name: maskName(customer.name), email: maskEmail(customer.email) };
}
