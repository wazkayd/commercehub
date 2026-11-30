import type { LivenessResponse, ReadinessResponse } from "@commercehub/contracts";
import { Router } from "express";

/** Resolves when the database answers a trivial query; rejects otherwise. */
export type DatabasePing = () => Promise<void>;

const PING_TIMEOUT_MS = 2_000;

async function isUp(ping: DatabasePing): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Database ping timed out")), PING_TIMEOUT_MS);
  });
  try {
    await Promise.race([ping(), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createHealthRouter(deps: { pingDatabase: DatabasePing }): Router {
  const router = Router();

  // Liveness: is the process serving requests? Deliberately touches no dependencies,
  // so a database outage does not cause the platform to restart a healthy process.
  router.get("/live", (_req, res) => {
    const body: LivenessResponse = { status: "ok" };
    res.json(body);
  });

  // Readiness: can the process do useful work right now?
  router.get("/ready", async (req, res) => {
    const databaseUp = await isUp(deps.pingDatabase);
    if (!databaseUp) req.log.warn("Readiness check failed: database is unreachable");

    const body: ReadinessResponse = {
      status: databaseUp ? "ready" : "not_ready",
      checks: { database: databaseUp ? "up" : "down" },
    };
    res.status(databaseUp ? 200 : 503).json(body);
  });

  return router;
}
