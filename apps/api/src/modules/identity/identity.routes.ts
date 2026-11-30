import { loginRequestSchema, registerRequestSchema, type AuthResponse } from "@commercehub/contracts";
import { Router, type Request, type RequestHandler, type Response } from "express";
import { parseBody } from "../../http/validate";
import { getAuth, requireAuth, requireRole } from "./auth.middleware";
import type { IdentityService } from "./identity.service";
import { clearSessionCookie, setSessionCookie, type SessionCookieConfig } from "./session-cookie";
import type { SessionService } from "./session.service";

interface IdentityRouterDeps {
  identity: IdentityService;
  sessions: SessionService;
  cookie: SessionCookieConfig;
  /** Throttles credential endpoints against password guessing and bulk sign-ups. */
  credentialLimiter: RequestHandler;
  /** Runs after a successful register or login, e.g. to adopt the visitor's anonymous cart. */
  onSignedIn?: (req: Request, res: Response, userId: string) => Promise<void>;
}

export function createAuthRouter(deps: IdentityRouterDeps): Router {
  const router = Router();

  router.post("/register", deps.credentialLimiter, async (req, res) => {
    const input = parseBody(registerRequestSchema, req);
    const user = await deps.identity.register(input);

    const session = await deps.sessions.create(user.id);
    setSessionCookie(res, deps.cookie, session.token, session.expiresAt);
    await deps.onSignedIn?.(req, res, user.id);

    const body: AuthResponse = { user };
    res.status(201).json(body);
  });

  router.post("/login", deps.credentialLimiter, async (req, res) => {
    const input = parseBody(loginRequestSchema, req);
    const user = await deps.identity.verifyCredentials(input);

    // Signing in replaces any existing session rather than reusing its token (session fixation).
    if (req.auth) await deps.sessions.revoke(req.auth.sessionId);
    const session = await deps.sessions.create(user.id);
    setSessionCookie(res, deps.cookie, session.token, session.expiresAt);
    await deps.onSignedIn?.(req, res, user.id);

    const body: AuthResponse = { user };
    res.json(body);
  });

  // Idempotent: succeeds whether or not a session exists, and removes it server-side,
  // so a copied cookie stops working the moment the user signs out.
  router.post("/logout", async (req, res) => {
    if (req.auth) await deps.sessions.revoke(req.auth.sessionId);
    clearSessionCookie(res, deps.cookie);
    res.status(204).end();
  });

  router.get("/me", requireAuth, (req, res) => {
    const body: AuthResponse = { user: getAuth(req).user };
    res.json(body);
  });

  return router;
}

/**
 * Everything under /admin requires the ADMIN role. The guard is applied once to the router,
 * so a new admin route cannot be added without it.
 */
export function createAdminRouter(sections: Router[] = []): Router {
  const router = Router();
  router.use(requireRole("ADMIN"));

  // Lets the merchant workspace confirm, on the server, that the visitor is an administrator.
  router.get("/session", (req, res) => {
    const body: AuthResponse = { user: getAuth(req).user };
    res.json(body);
  });

  // Feature areas (catalogue, orders, …) mount here, after the guard.
  for (const section of sections) router.use(section);

  return router;
}
