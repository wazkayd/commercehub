"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { Button } from "../ui/Button";

/** Removes one product from the wishlist page and reloads the list from the server. */
export function WishlistRemoveButton({ productId, productName }: { productId: string; productName: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function remove() {
    setPending(true);
    setFailed(false);
    try {
      await apiRequest(`/wishlist/${productId}`, { method: "DELETE" });
      router.refresh();
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="text" onClick={remove} pending={pending} aria-label={`Remove ${productName} from your wishlist`}>
        Remove
      </Button>
      {failed ? <span role="alert">Could not remove it. Try again.</span> : null}
    </>
  );
}
