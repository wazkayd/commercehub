import { SLUG_PATTERN, reviewInputSchema, reviewQuerySchema } from "@commercehub/contracts";
import { Router, type Request } from "express";
import { HttpError } from "../../http/errors";
import { parseBody, parseQuery, uuidParam } from "../../http/validate";
import { getAuth, requireAuth } from "../identity/auth.middleware";
import type { EngagementService } from "./engagement.service";

function slugParam(req: Request): string {
  const slug = req.params.slug;
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug)) throw HttpError.notFound("Product not found");
  return slug;
}

/**
 * Wishlist and reviews. Reading reviews is public; everything else acts on the signed-in
 * customer's own data, identified by their session and never by an id in the request.
 */
export function createEngagementRouter(engagement: EngagementService): Router {
  const router = Router();

  // ---- Wishlist -----------------------------------------------------------

  router.get("/wishlist", requireAuth, async (req, res) => {
    res.json({ items: await engagement.wishlist(getAuth(req).user.id) });
  });

  // Before "/wishlist/:productId", so "ids" is not read as a product id. Open to everyone:
  // a visitor who is not signed in simply has nothing saved.
  router.get("/wishlist/ids", async (req, res) => {
    const user = req.auth?.user;
    res.json({ signedIn: Boolean(user), productIds: user ? await engagement.savedIds(user.id) : [] });
  });

  router.get("/wishlist/:productId", requireAuth, async (req, res) => {
    res.json({ saved: await engagement.isSaved(getAuth(req).user.id, uuidParam(req, "productId")) });
  });

  router.put("/wishlist/:productId", requireAuth, async (req, res) => {
    await engagement.save(getAuth(req).user.id, uuidParam(req, "productId"));
    res.json({ saved: true });
  });

  router.delete("/wishlist/:productId", requireAuth, async (req, res) => {
    await engagement.unsave(getAuth(req).user.id, uuidParam(req, "productId"));
    res.json({ saved: false });
  });

  // ---- Reviews ------------------------------------------------------------

  router.get("/products/:slug/reviews", async (req, res) => {
    const { page, pageSize } = parseQuery(reviewQuerySchema, req);
    res.json(await engagement.listReviews(slugParam(req), page, pageSize));
  });

  router.get("/products/:slug/reviews/mine", requireAuth, async (req, res) => {
    res.json(await engagement.eligibility(getAuth(req).user.id, slugParam(req)));
  });

  router.put("/products/:slug/reviews/mine", requireAuth, async (req, res) => {
    const input = parseBody(reviewInputSchema, req);
    const slug = slugParam(req);
    await engagement.writeReview(getAuth(req).user.id, slug, input);
    res.json(await engagement.eligibility(getAuth(req).user.id, slug));
  });

  router.delete("/products/:slug/reviews/mine", requireAuth, async (req, res) => {
    const slug = slugParam(req);
    await engagement.deleteReview(getAuth(req).user.id, slug);
    res.json(await engagement.eligibility(getAuth(req).user.id, slug));
  });

  return router;
}
