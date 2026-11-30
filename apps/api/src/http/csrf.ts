import type { RequestHandler } from "express";
import { HttpError } from "./errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const SAME_PARTY_FETCH_SITES = new Set(["same-origin", "same-site", "none"]);

/**
 * CSRF defence for cookie-authenticated, state-changing requests, layered on SameSite=Lax cookies.
 *
 * A forged request is sent by the victim's browser, and browsers attach `Origin` (and modern ones
 * `Sec-Fetch-Site`) to such requests; page scripts cannot set or remove either header. So:
 *   - `Origin` present  -> it must be one of our own web origins.
 *   - only `Sec-Fetch-Site` present -> it must not be cross-site.
 *   - neither present   -> not a browser (curl, server-to-server), so there is no victim session to ride.
 */
export function verifyRequestOrigin(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);

  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const origin = req.get("origin");
    if (origin !== undefined) {
      if (!allowed.has(origin)) throw new HttpError("FORBIDDEN", "Request origin is not allowed");
      next();
      return;
    }

    const fetchSite = req.get("sec-fetch-site");
    if (fetchSite !== undefined && !SAME_PARTY_FETCH_SITES.has(fetchSite)) {
      throw new HttpError("FORBIDDEN", "Request origin is not allowed");
    }
    next();
  };
}
