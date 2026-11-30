import { apiErrorSchema, livenessResponseSchema, readinessResponseSchema } from "@commercehub/contracts";
import { pino } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";

const ALLOWED_ORIGIN = "http://localhost:3000";

function buildApp(pingDatabase: () => Promise<void> = async () => {}) {
  return createApp({
    env: { CORS_ORIGINS: [ALLOWED_ORIGIN] },
    logger: pino({ level: "silent" }),
    pingDatabase,
  });
}

describe("GET /health/live", () => {
  it("reports ok without touching the database", async () => {
    const app = buildApp(async () => {
      throw new Error("database is down");
    });

    const response = await request(app).get("/health/live");

    expect(response.status).toBe(200);
    expect(livenessResponseSchema.parse(response.body)).toEqual({ status: "ok" });
  });
});

describe("GET /health/ready", () => {
  it("returns 200 when the database responds", async () => {
    const response = await request(buildApp()).get("/health/ready");

    expect(response.status).toBe(200);
    expect(readinessResponseSchema.parse(response.body)).toEqual({
      status: "ready",
      checks: { database: "up" },
    });
  });

  it("returns 503 when the database is unreachable, without leaking the cause", async () => {
    const app = buildApp(async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
    });

    const response = await request(app).get("/health/ready");

    expect(response.status).toBe(503);
    expect(readinessResponseSchema.parse(response.body)).toEqual({
      status: "not_ready",
      checks: { database: "down" },
    });
    expect(JSON.stringify(response.body)).not.toContain("10.0.0.5");
  });
});

describe("error envelope", () => {
  it("returns NOT_FOUND in the shared envelope for unknown routes", async () => {
    const response = await request(buildApp()).get("/does-not-exist");

    expect(response.status).toBe(404);
    const body = apiErrorSchema.parse(response.body);
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.requestId).toBe(response.headers["x-request-id"]);
  });

  it("returns VALIDATION_FAILED for malformed JSON instead of a 500", async () => {
    const response = await request(buildApp())
      .post("/does-not-exist")
      .set("content-type", "application/json")
      .send("{ not json");

    expect(response.status).toBe(400);
    expect(apiErrorSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
  });
});

describe("request ids", () => {
  it("echoes a well-formed incoming x-request-id", async () => {
    const response = await request(buildApp()).get("/health/live").set("x-request-id", "req-12345678");

    expect(response.headers["x-request-id"]).toBe("req-12345678");
  });

  it("replaces a malformed incoming x-request-id", async () => {
    const response = await request(buildApp()).get("/health/live").set("x-request-id", "bad id\twith spaces");

    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("security headers and CORS", () => {
  it("does not advertise the framework and sets baseline security headers", async () => {
    const response = await request(buildApp()).get("/health/live");

    expect(response.headers["x-powered-by"]).toBeUndefined();
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("allows credentialed requests from a configured origin", async () => {
    const response = await request(buildApp()).get("/health/live").set("origin", ALLOWED_ORIGIN);

    expect(response.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("does not grant CORS access to an unknown origin", async () => {
    const response = await request(buildApp()).get("/health/live").set("origin", "https://evil.example");

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
