import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { HttpError } from "./errors";

export interface RateLimitOptions {
  windowMs: number;
  /** Maximum failed requests per client address in the window. */
  limit: number;
}

/**
 * Per-address limiter for credential endpoints. Only failed attempts count, so a customer who
 * signs in normally is never throttled. Counters are in memory, which suits a single API
 * instance; a shared store would be needed before running several.
 */
export function createCredentialLimiter(options: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (_req, _res, next) => {
      next(new HttpError("RATE_LIMITED", "Too many attempts. Please wait a few minutes and try again."));
    },
  });
}
