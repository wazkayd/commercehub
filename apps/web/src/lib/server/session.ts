import "server-only";
import { authResponseSchema, type User } from "@commercehub/contracts";
import { cookies } from "next/headers";
import { cache } from "react";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

export type SessionResult =
  | { status: "authenticated"; user: User }
  | { status: "anonymous" }
  | { status: "forbidden" }
  | { status: "unavailable" };

/**
 * Asks the API who the visitor is by forwarding their cookies. The web app never decodes
 * the session itself: the API is the single authority on identity and roles.
 */
async function fetchSession(path: string): Promise<SessionResult> {
  const cookieHeader = (await cookies()).toString();
  if (!cookieHeader) return { status: "anonymous" };

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      headers: { cookie: cookieHeader },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    return { status: "unavailable" };
  }

  if (response.status === 401) return { status: "anonymous" };
  if (response.status === 403) return { status: "forbidden" };
  if (!response.ok) return { status: "unavailable" };

  const parsed = authResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? { status: "authenticated", user: parsed.data.user } : { status: "unavailable" };
}

// `cache` de-duplicates within one server render, so several components can ask without extra calls.

/** The signed-in visitor, whatever their role. */
export const getCurrentUser = cache(() => fetchSession("/auth/me"));

/** Succeeds only for administrators; the API decides, using the role stored in the database. */
export const getAdminSession = cache(() => fetchSession("/admin/session"));
