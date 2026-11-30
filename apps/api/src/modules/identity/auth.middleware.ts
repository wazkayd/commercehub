import type { User, UserRole } from "@commercehub/contracts";
import type { Request, RequestHandler } from "express";
import { HttpError } from "../../http/errors";
import { clearSessionCookie, setSessionCookie, type SessionCookieConfig } from "./session-cookie";
import type { SessionService } from "./session.service";

export interface AuthContext {
  sessionId: string;
  user: User;
}

declare module "express-serve-static-core" {
  interface Request {
    /** Set by `authenticate` when the request carries a valid session. */
    auth?: AuthContext;
  }
}

/**
 * Resolves the session cookie, if any, into `req.auth`. It never rejects a request:
 * routes decide whether authentication is required via `requireAuth` / `requireRole`.
 */
export function authenticate(sessions: SessionService, cookie: SessionCookieConfig): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[cookie.name];
    if (typeof token !== "string" || token.length === 0) {
      next();
      return;
    }

    const session = await sessions.resolve(token);
    if (!session) {
      // Stale or forged cookie: remove it so the browser stops sending it.
      clearSessionCookie(res, cookie);
      next();
      return;
    }

    if (session.renewed) setSessionCookie(res, cookie, token, session.expiresAt);
    req.auth = { sessionId: session.sessionId, user: session.user };
    next();
  };
}

/** Narrows `req.auth` for handlers mounted behind `requireAuth` / `requireRole`. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw new HttpError("UNAUTHENTICATED", "Sign in to continue");
  return req.auth;
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  getAuth(req);
  next();
};

/** 401 when not signed in, 403 when signed in without the role. The role comes from the database, never the client. */
export function requireRole(role: UserRole): RequestHandler {
  return (req, _res, next) => {
    const { user } = getAuth(req);
    if (user.role !== role) {
      throw new HttpError("FORBIDDEN", "You do not have permission to do this");
    }
    next();
  };
}
