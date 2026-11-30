import "server-only";
import { cookies } from "next/headers";
import type { z } from "zod";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

export type ServerApiResult<Data> =
  | { ok: true; data: Data }
  | { ok: false; reason: "unauthenticated" | "forbidden" | "not_found" | "unavailable" };

/**
 * Server-side read from the API on behalf of the visitor, forwarding their cookies so the
 * API applies its own authorization. Never throws: pages render an explicit state for each
 * failure reason instead of crashing.
 */
export async function serverApiGet<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
): Promise<ServerApiResult<z.infer<Schema>>> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      headers: { cookie: (await cookies()).toString() },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return { ok: false, reason: "unavailable" };
  }

  if (response.status === 401) return { ok: false, reason: "unauthenticated" };
  if (response.status === 403) return { ok: false, reason: "forbidden" };
  if (response.status === 404) return { ok: false, reason: "not_found" };
  if (!response.ok) return { ok: false, reason: "unavailable" };

  const parsed = schema.safeParse(await response.json().catch(() => null));
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: "unavailable" };
}
