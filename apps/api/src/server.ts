import "dotenv/config";
import { buildApp } from "./app";
import { InvalidEnvError, loadEnv, type Env } from "./config/env";
import { createLogger } from "./lib/logger";
import { createPrismaClient } from "./lib/prisma";

const SHUTDOWN_TIMEOUT_MS = 10_000;

function loadEnvOrExit(): Env {
  try {
    return loadEnv();
  } catch (error) {
    if (error instanceof InvalidEnvError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const env = loadEnvOrExit();
const logger = createLogger(env);
const prisma = createPrismaClient(env.DATABASE_URL);

const { app, orders } = buildApp({ env, logger, db: prisma });

// Returns stock held by unpaid orders once their payment window has passed.
// One timer suits a single API instance; several instances would need a shared scheduler.
const EXPIRY_SWEEP_MS = 60_000;
const expirySweep = setInterval(() => {
  orders
    .expireStaleOrders()
    .then((count) => count > 0 && logger.info({ count }, "Processed expired unpaid orders"))
    .catch((error: unknown) => logger.error({ err: error }, "Expiry sweep failed"));
}, EXPIRY_SWEEP_MS);
expirySweep.unref();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, "CommerceHub API listening");
});

/** Stop accepting connections, let in-flight requests finish, then release the database pool. */
function shutdown(signal: string): void {
  logger.info({ signal }, "Shutting down");
  clearInterval(expirySweep);

  const forceExit = setTimeout(() => {
    logger.error("Shutdown timed out; forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  server.close((closeError) => {
    prisma
      .$disconnect()
      .catch((disconnectError: unknown) => logger.error({ err: disconnectError }, "Error disconnecting database"))
      .finally(() => process.exit(closeError ? 1 : 0));
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
