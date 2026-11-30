import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Env } from "./config/env";
import { verifyRequestOrigin } from "./http/csrf";
import { errorHandler, notFoundHandler } from "./http/error-handler";
import { createCredentialLimiter, type RateLimitOptions } from "./http/rate-limit";
import type { Logger } from "./lib/logger";
import type { PrismaClient } from "./lib/prisma";
import { createHealthRouter, type DatabasePing } from "./modules/health/health.routes";
import { authenticate } from "./modules/identity/auth.middleware";
import { createAdminRouter, createAuthRouter } from "./modules/identity/identity.routes";
import { createIdentityService } from "./modules/identity/identity.service";
import { sessionCookieConfig } from "./modules/identity/session-cookie";
import { createSessionService } from "./modules/identity/session.service";

export interface AppDependencies {
  env: Pick<Env, "CORS_ORIGINS" | "NODE_ENV" | "SESSION_TTL_DAYS" | "TRUST_PROXY">;
  logger: Logger;
  db: PrismaClient;
  /** Overridable so tests can simulate a database outage. */
  pingDatabase?: DatabasePing;
  /** Overridable so tests can exercise throttling without thousands of requests. */
  credentialRateLimit?: RateLimitOptions;
  /** Overridable clock, so tests can move time forward to expire sessions. */
  now?: () => Date;
}

const REQUEST_ID_PATTERN = /^[\w-]{8,64}$/;
const DEFAULT_CREDENTIAL_RATE_LIMIT: RateLimitOptions = { windowMs: 15 * 60 * 1000, limit: 10 };

/**
 * Builds the Express application. All infrastructure is injected, so tests exercise the
 * real HTTP stack against a test database without a listening port.
 */
export function createApp(deps: AppDependencies): Express {
  const { env, db } = deps;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger: deps.logger,
      // Honour an upstream request id only if it looks like one; otherwise mint our own.
      genReqId: (req, res) => {
        const incoming = req.headers["x-request-id"];
        const id = typeof incoming === "string" && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      // Health probes run every few seconds; logging each success is noise.
      autoLogging: { ignore: (req) => req.url?.startsWith("/health") ?? false },
    }),
  );

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));

  const pingDatabase: DatabasePing =
    deps.pingDatabase ??
    (async () => {
      await db.$queryRaw`SELECT 1`;
    });
  app.use("/health", createHealthRouter({ pingDatabase }));

  app.use(verifyRequestOrigin(env.CORS_ORIGINS));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  const cookie = sessionCookieConfig(env.NODE_ENV);
  const sessions = createSessionService(db, { ttlDays: env.SESSION_TTL_DAYS, now: deps.now });
  const identity = createIdentityService(db);

  app.use(authenticate(sessions, cookie));

  app.use(
    "/auth",
    createAuthRouter({
      identity,
      sessions,
      cookie,
      credentialLimiter: createCredentialLimiter(deps.credentialRateLimit ?? DEFAULT_CREDENTIAL_RATE_LIMIT),
    }),
  );
  app.use("/admin", createAdminRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
