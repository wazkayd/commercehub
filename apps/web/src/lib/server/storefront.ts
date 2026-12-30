import "server-only";
import {
  demoAccessSchema,
  productCardListSchema,
  reviewListSchema,
  storefrontCategoryListSchema,
  storefrontProductResponseSchema,
} from "@commercehub/contracts";
import { cache } from "react";
import type { z } from "zod";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

export type PublicApiResult<Data> = { ok: true; data: Data } | { ok: false; reason: "not_found" | "unavailable" };

/**
 * Reads public catalogue data. No cookies are forwarded: these responses are the same for
 * every visitor. Never throws, so each page can render a deliberate state for a failure.
 */
async function publicApiGet<Schema extends z.ZodType>(path: string, schema: Schema): Promise<PublicApiResult<z.infer<Schema>>> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (response.status === 404) return { ok: false, reason: "not_found" };
  if (!response.ok) return { ok: false, reason: "unavailable" };

  const parsed = schema.safeParse(await response.json().catch(() => null));
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: "unavailable" };
}

export function fetchProducts(params: URLSearchParams) {
  return publicApiGet(`/products?${params}`, productCardListSchema);
}

// `cache` shares one request between a page and its generateMetadata.
export const fetchProduct = cache((slug: string) =>
  publicApiGet(`/products/${encodeURIComponent(slug)}`, storefrontProductResponseSchema),
);

export function fetchReviews(slug: string, page: number) {
  return publicApiGet(`/products/${encodeURIComponent(slug)}/reviews?page=${page}`, reviewListSchema);
}

/** Whether this store offers the read-only merchant demo. The same answer for every visitor. */
export function fetchDemoAccess() {
  return publicApiGet("/auth/demo", demoAccessSchema);
}

export const fetchCategories = cache(() => publicApiGet("/categories", storefrontCategoryListSchema));
