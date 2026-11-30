import { describe, expect, it } from "vitest";
import { InvalidEnvError, loadEnv } from "./env";

const valid = {
  DATABASE_URL: "postgresql://user:s3cret-pass@localhost:5433/commercehub",
};

describe("loadEnv", () => {
  it("applies defaults when only required variables are set", () => {
    const env = loadEnv(valid);

    expect(env).toMatchObject({
      NODE_ENV: "development",
      PORT: 4000,
      LOG_LEVEL: "info",
      CORS_ORIGINS: ["http://localhost:3000"],
      STORE_CURRENCY: "NGN",
    });
  });

  it("coerces PORT and splits CORS_ORIGINS into a trimmed list", () => {
    const env = loadEnv({
      ...valid,
      PORT: "8080",
      CORS_ORIGINS: "https://shop.example.com , https://admin.example.com",
    });

    expect(env.PORT).toBe(8080);
    expect(env.CORS_ORIGINS).toEqual(["https://shop.example.com", "https://admin.example.com"]);
  });

  it("rejects a missing DATABASE_URL and names the variable", () => {
    expect(() => loadEnv({})).toThrowError(InvalidEnvError);
    expect(() => loadEnv({})).toThrowError(/DATABASE_URL/);
  });

  it("rejects a non-PostgreSQL DATABASE_URL", () => {
    expect(() => loadEnv({ DATABASE_URL: "mysql://localhost/shop" })).toThrowError(/postgresql:\/\//);
  });

  it("rejects an invalid CORS origin", () => {
    expect(() => loadEnv({ ...valid, CORS_ORIGINS: "not-a-url" })).toThrowError(/CORS_ORIGINS/);
  });

  it("rejects an out-of-range PORT", () => {
    expect(() => loadEnv({ ...valid, PORT: "70000" })).toThrowError(/PORT/);
  });

  it("never includes secret values in the error message", () => {
    try {
      loadEnv({ ...valid, PORT: "not-a-port" });
      expect.unreachable("loadEnv should have thrown");
    } catch (error) {
      expect((error as Error).message).not.toContain("s3cret-pass");
    }
  });
});
