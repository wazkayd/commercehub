import { addCartItemSchema, updateCartItemSchema, type Cart } from "@commercehub/contracts";
import { Router, type CookieOptions, type Request, type Response } from "express";
import { parseBody, uuidParam } from "../../http/validate";
import type { CartOwner, CartService } from "./cart.service";

export interface CartCookieConfig {
  name: string;
  secure: boolean;
}

const CART_COOKIE_DAYS = 30;

export function cartCookieConfig(nodeEnv: string): CartCookieConfig {
  const secure = nodeEnv === "production";
  return { name: secure ? "__Host-ch_cart" : "ch_cart", secure };
}

function cookieOptions(config: CartCookieConfig): CookieOptions {
  return { httpOnly: true, secure: config.secure, sameSite: "lax", path: "/" };
}

export function clearCartCookie(res: Response, config: CartCookieConfig): void {
  res.clearCookie(config.name, cookieOptions(config));
}

export function readGuestCartToken(req: Request, config: CartCookieConfig): string | undefined {
  const token: unknown = req.cookies?.[config.name];
  return typeof token === "string" && token.length > 0 && token.length <= 128 ? token : undefined;
}

/** A signed-in visitor always uses their account's cart; otherwise the browser's cookie cart. */
export function cartOwner(req: Request, config: CartCookieConfig): CartOwner | null {
  if (req.auth) return { kind: "user", userId: req.auth.user.id };
  const token = readGuestCartToken(req, config);
  return token ? { kind: "guest", token } : null;
}

/**
 * Public cart endpoints. There is no cart id in any URL: the cart is always the caller's own,
 * resolved from their session or cart cookie.
 */
export function createCartRouter(carts: CartService, config: CartCookieConfig): Router {
  const router = Router();
  const send = (res: Response, cart: Cart, status = 200) => res.status(status).json({ cart });

  router.get("/", async (req, res) => {
    send(res, await carts.get(cartOwner(req, config)));
  });

  router.post("/items", async (req, res) => {
    const input = parseBody(addCartItemSchema, req);
    const { cart, guestToken } = await carts.addItem(cartOwner(req, config), input);
    if (guestToken) {
      res.cookie(config.name, guestToken, { ...cookieOptions(config), maxAge: CART_COOKIE_DAYS * 24 * 60 * 60 * 1000 });
    }
    send(res, cart, 201);
  });

  router.patch("/items/:id", async (req, res) => {
    const { quantity } = parseBody(updateCartItemSchema, req);
    send(res, await carts.setQuantity(cartOwner(req, config), uuidParam(req, "id"), quantity));
  });

  router.delete("/items/:id", async (req, res) => {
    send(res, await carts.removeItem(cartOwner(req, config), uuidParam(req, "id")));
  });

  router.post("/accept-changes", async (req, res) => {
    send(res, await carts.acceptChanges(cartOwner(req, config)));
  });

  return router;
}
