import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Env } from "./config/env";
import { errorHandler, notFoundHandler } from "./http/error-handler";
import type { Logger } from "./lib/logger";
import { createHealthRouter, type DatabasePing } from "./modules/health/health.routes";

export interface AppDependencies {
  env: Pick<Env, "CORS_ORIGINS">;
  logger: Logger;
  pingDatabase: DatabasePing;
}

const REQUEST_ID_PATTERN = /^[\w-]{8,64}$/;

/**
 * Builds the Express application. All infrastructure is injected, so tests can
 * exercise the real HTTP stack without a database or a listening port.
 */
export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.disable("x-powered-by");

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
  app.use(
    cors({
      origin: deps.env.CORS_ORIGINS,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.use("/health", createHealthRouter({ pingDatabase: deps.pingDatabase }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
