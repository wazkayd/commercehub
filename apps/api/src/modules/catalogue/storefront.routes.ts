import { SLUG_PATTERN, storefrontProductQuerySchema } from "@commercehub/contracts";
import { Router } from "express";
import { HttpError } from "../../http/errors";
import { parseQuery } from "../../http/validate";
import type { StorefrontService } from "./storefront.service";

/** Public, read-only catalogue. No authentication: this is what any visitor may see. */
export function createStorefrontRouter(storefront: StorefrontService): Router {
  const router = Router();

  router.get("/categories", async (_req, res) => {
    res.json({ items: await storefront.listCategories() });
  });

  router.get("/products", async (req, res) => {
    res.json(await storefront.listProducts(parseQuery(storefrontProductQuerySchema, req)));
  });

  router.get("/products/:slug", async (req, res) => {
    const { slug } = req.params;
    if (!slug || !SLUG_PATTERN.test(slug)) throw HttpError.notFound("Product not found");
    res.json(await storefront.getProduct(slug));
  });

  return router;
}
