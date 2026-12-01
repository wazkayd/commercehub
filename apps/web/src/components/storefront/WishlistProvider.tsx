"use client";

import { wishlistIdsSchema, wishlistStatusSchema } from "@commercehub/contracts";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiRequestError, apiRequest } from "@/lib/api-client";
import { AUTH_CHANGED_EVENT } from "../cart/CartProvider";

type WishlistStatus = "loading" | "signed-out" | "ready";

interface WishlistContextValue {
  status: WishlistStatus;
  isSaved: (productId: string) => boolean;
  /**
   * Saves or removes a product. Resolves "signed-out" (without changing anything) when nobody
   * is signed in, and rejects when the server could not be reached.
   */
  toggle: (productId: string) => Promise<"saved" | "removed" | "signed-out">;
  reload: () => Promise<void>;
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

interface WishlistProviderProps {
  children: ReactNode;
  /** Supplies the saved product ids up front instead of fetching them; used by tests. */
  initialIds?: string[] | "signed-out";
}

/**
 * One wishlist for the whole storefront. Every heart button reads from it, so a page of
 * product cards costs a single request instead of one per card.
 */
export function WishlistProvider({ children, initialIds }: WishlistProviderProps) {
  const [status, setStatus] = useState<WishlistStatus>(
    initialIds === undefined ? "loading" : initialIds === "signed-out" ? "signed-out" : "ready",
  );
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set(Array.isArray(initialIds) ? initialIds : []));
  const statusRef = useRef<WishlistStatus>(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const reload = useCallback(async () => {
    try {
      const { signedIn, productIds } = await apiRequest("/wishlist/ids", { schema: wishlistIdsSchema });
      setIds(new Set(productIds));
      statusRef.current = signedIn ? "ready" : "signed-out";
      setStatus(statusRef.current);
    } catch {
      // If the list cannot be loaded, behave as signed out: the heart then leads to the
      // sign-in page instead of doing nothing.
      setIds(new Set());
      statusRef.current = "signed-out";
      setStatus("signed-out");
    }
  }, []);

  useEffect(() => {
    if (initialIds !== undefined) return;
    // Loading the visitor's saved products from the server is the external sync this effect exists for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload, initialIds]);

  // Signing in or out changes whose wishlist this is.
  useEffect(() => {
    const onAuthChanged = () => void reload();
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
  }, [reload]);

  const toggle = useCallback<WishlistContextValue["toggle"]>(
    async (productId) => {
      if (statusRef.current !== "ready") {
        // The visitor may have signed in on another page since the list was loaded.
        await reload();
        if ((statusRef.current as WishlistStatus) !== "ready") return "signed-out";
      }
      const saving = !ids.has(productId);
      try {
        const { saved } = await apiRequest(`/wishlist/${productId}`, {
          method: saving ? "PUT" : "DELETE",
          schema: wishlistStatusSchema,
        });
        setIds((current) => {
          const next = new Set(current);
          if (saved) next.add(productId);
          else next.delete(productId);
          return next;
        });
        return saved ? "saved" : "removed";
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === "UNAUTHENTICATED") {
          setIds(new Set());
          setStatus("signed-out");
          return "signed-out";
        }
        throw error;
      }
    },
    [ids, reload],
  );

  const value = useMemo<WishlistContextValue>(
    () => ({ status, isSaved: (productId) => ids.has(productId), toggle, reload }),
    [status, ids, toggle, reload],
  );

  return <WishlistContext value={value}>{children}</WishlistContext>;
}

export function useWishlist(): WishlistContextValue {
  const value = useContext(WishlistContext);
  if (!value) throw new Error("useWishlist must be used inside a WishlistProvider");
  return value;
}
