"use client";

import { cartResponseSchema, type Cart } from "@commercehub/contracts";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiRequest } from "@/lib/api-client";

/** Dispatched on `window` after sign-in or sign-out, because the visitor's cart changes with it. */
export const AUTH_CHANGED_EVENT = "commercehub:auth-changed";

type CartStatus = "loading" | "ready" | "error";

interface CartContextValue {
  /** Null until the first load finishes. */
  cart: Cart | null;
  status: CartStatus;
  reload: () => Promise<void>;
  /** Each action resolves with the server's updated cart, or rejects with an ApiRequestError. */
  addItem: (variantId: string, quantity: number) => Promise<Cart>;
  setQuantity: (itemId: string, quantity: number) => Promise<Cart>;
  removeItem: (itemId: string) => Promise<Cart>;
  acceptChanges: () => Promise<Cart>;
}

const CartContext = createContext<CartContextValue | null>(null);

interface CartProviderProps {
  children: ReactNode;
  /** Supplies the cart up front instead of fetching it; used by tests. */
  initialCart?: Cart;
}

/**
 * Holds the visitor's cart for the storefront. The server is the only source of truth:
 * every action sends a request and replaces local state with the cart the server returns,
 * so the UI never shows a total the server did not compute.
 */
export function CartProvider({ children, initialCart }: CartProviderProps) {
  const [cart, setCart] = useState<Cart | null>(initialCart ?? null);
  const [status, setStatus] = useState<CartStatus>(initialCart ? "ready" : "loading");

  const reload = useCallback(async () => {
    try {
      const response = await apiRequest("/cart", { schema: cartResponseSchema });
      setCart(response.cart);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (initialCart) return;
    // Loading the visitor's cart from the server is the external sync this effect exists for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [initialCart, reload]);

  useEffect(() => {
    const onAuthChanged = () => void reload();
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
  }, [reload]);

  const value = useMemo<CartContextValue>(() => {
    const mutate = async (path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) => {
      const response = await apiRequest(path, { method, body, schema: cartResponseSchema });
      setCart(response.cart);
      setStatus("ready");
      return response.cart;
    };
    return {
      cart,
      status,
      reload,
      addItem: (variantId, quantity) => mutate("/cart/items", "POST", { variantId, quantity }),
      setQuantity: (itemId, quantity) => mutate(`/cart/items/${itemId}`, "PATCH", { quantity }),
      removeItem: (itemId) => mutate(`/cart/items/${itemId}`, "DELETE"),
      acceptChanges: () => mutate("/cart/accept-changes", "POST"),
    };
  }, [cart, status, reload]);

  return <CartContext value={value}>{children}</CartContext>;
}

export function useCart(): CartContextValue {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be used inside a CartProvider");
  return value;
}
