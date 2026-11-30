import { apiErrorSchema, authResponseSchema } from "@commercehub/contracts";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ALLOWED_ORIGIN,
  SESSION_COOKIE,
  buildTestApp,
  cookieValue,
  createUser,
  db,
  findSetCookie,
  resetDatabase,
} from "../../../test/helpers";

const PASSWORD = "correct-horse-battery";
const DAY_MS = 24 * 60 * 60 * 1000;

const validRegistration = { name: "Ada Obi", email: "ada@example.com", password: PASSWORD };

function errorCode(body: unknown): string {
  return apiErrorSchema.parse(body).error.code;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("POST /auth/register", () => {
  it("creates a customer, signs them in and returns only public fields", async () => {
    const response = await request(buildTestApp()).post("/auth/register").send(validRegistration);

    expect(response.status).toBe(201);
    const { user } = authResponseSchema.parse(response.body);
    expect(user).toMatchObject({ email: "ada@example.com", name: "Ada Obi", role: "CUSTOMER" });
    expect(Object.keys(response.body.user).sort()).toEqual(["email", "id", "name", "role"]);
  });

  it("sets an HttpOnly, SameSite=Lax session cookie scoped to the whole site", async () => {
    const response = await request(buildTestApp()).post("/auth/register").send(validRegistration);

    const cookie = findSetCookie(response.headers, SESSION_COOKIE);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).toMatch(/Expires=/i);
  });

  it("ignores a role supplied by the client", async () => {
    const response = await request(buildTestApp())
      .post("/auth/register")
      .send({ ...validRegistration, role: "ADMIN" });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe("CUSTOMER");
    expect((await db.user.findUniqueOrThrow({ where: { email: "ada@example.com" } })).role).toBe("CUSTOMER");
  });

  it("stores an Argon2id hash, never the password", async () => {
    await request(buildTestApp()).post("/auth/register").send(validRegistration);

    const stored = await db.user.findUniqueOrThrow({ where: { email: "ada@example.com" } });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored.passwordHash).not.toContain(PASSWORD);
  });

  it("normalises the email, so the same address in another case is a duplicate", async () => {
    const app = buildTestApp();
    await request(app).post("/auth/register").send(validRegistration);

    const response = await request(app)
      .post("/auth/register")
      .send({ ...validRegistration, email: "  ADA@Example.com " });

    expect(response.status).toBe(409);
    expect(errorCode(response.body)).toBe("CONFLICT");
    expect(await db.user.count()).toBe(1);
  });

  it("allows only one of two simultaneous registrations for the same email", async () => {
    const app = buildTestApp();

    const responses = await Promise.all([
      request(app).post("/auth/register").send(validRegistration),
      request(app).post("/auth/register").send(validRegistration),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.user.count()).toBe(1);
  });

  it("rejects invalid input with a field-level issue list and creates nothing", async () => {
    const response = await request(buildTestApp())
      .post("/auth/register")
      .send({ name: "", email: "not-an-email", password: "short" });

    expect(response.status).toBe(400);
    const body = apiErrorSchema.parse(response.body);
    expect(body.error.code).toBe("VALIDATION_FAILED");
    expect(body.error.issues?.map((issue) => issue.path).sort()).toEqual(["email", "name", "password"]);
    expect(await db.user.count()).toBe(0);
  });

  it("rejects an over-long password before hashing it", async () => {
    const response = await request(buildTestApp())
      .post("/auth/register")
      .send({ ...validRegistration, password: "x".repeat(129) });

    expect(response.status).toBe(400);
  });
});

describe("POST /auth/login", () => {
  beforeEach(async () => {
    await createUser({ email: "ada@example.com", password: PASSWORD, name: "Ada Obi" });
  });

  it("signs in with correct credentials, whatever the email's case", async () => {
    const response = await request(buildTestApp())
      .post("/auth/login")
      .send({ email: "Ada@Example.com", password: PASSWORD });

    expect(response.status).toBe(200);
    expect(authResponseSchema.parse(response.body).user.email).toBe("ada@example.com");
    expect(findSetCookie(response.headers, SESSION_COOKIE)).toBeDefined();
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const app = buildTestApp();

    const wrongPassword = await request(app)
      .post("/auth/login")
      .send({ email: "ada@example.com", password: "wrong-password-1" });
    const unknownEmail = await request(app)
      .post("/auth/login")
      .send({ email: "nobody@example.com", password: "wrong-password-1" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
    expect(findSetCookie(wrongPassword.headers, SESSION_COOKIE)).toBeUndefined();
    expect(await db.session.count()).toBe(0);
  });

  it("stores only a hash of the session token", async () => {
    const response = await request(buildTestApp())
      .post("/auth/login")
      .send({ email: "ada@example.com", password: PASSWORD });

    const token = cookieValue(findSetCookie(response.headers, SESSION_COOKIE)!);
    const [session] = await db.session.findMany();
    expect(session?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(session?.tokenHash).not.toBe(token);
  });

  it("issues a new token on each sign-in and invalidates the one it replaces", async () => {
    const agent = request.agent(buildTestApp());

    const first = await agent.post("/auth/login").send({ email: "ada@example.com", password: PASSWORD });
    const firstToken = cookieValue(findSetCookie(first.headers, SESSION_COOKIE)!);
    const second = await agent.post("/auth/login").send({ email: "ada@example.com", password: PASSWORD });
    const secondToken = cookieValue(findSetCookie(second.headers, SESSION_COOKIE)!);

    expect(secondToken).not.toBe(firstToken);
    const replay = await request(buildTestApp()).get("/auth/me").set("Cookie", `${SESSION_COOKIE}=${firstToken}`);
    expect(replay.status).toBe(401);
    expect(await db.session.count()).toBe(1);
  });
});

describe("GET /auth/me", () => {
  it("returns 401 without a session", async () => {
    const response = await request(buildTestApp()).get("/auth/me");

    expect(response.status).toBe(401);
    expect(errorCode(response.body)).toBe("UNAUTHENTICATED");
  });

  it("returns the signed-in user", async () => {
    const agent = request.agent(buildTestApp());
    await agent.post("/auth/register").send(validRegistration);

    const response = await agent.get("/auth/me");

    expect(response.status).toBe(200);
    expect(authResponseSchema.parse(response.body).user.email).toBe("ada@example.com");
  });

  it("rejects a forged session cookie and tells the browser to drop it", async () => {
    const response = await request(buildTestApp())
      .get("/auth/me")
      .set("Cookie", `${SESSION_COOKIE}=not-a-real-token`);

    expect(response.status).toBe(401);
    expect(findSetCookie(response.headers, SESSION_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe("session lifetime", () => {
  it("rejects and deletes a session after it expires", async () => {
    let now = new Date();
    const app = buildTestApp({ now: () => now });
    const agent = request.agent(app);
    await agent.post("/auth/register").send(validRegistration);

    now = new Date(now.getTime() + 8 * DAY_MS);
    const response = await agent.get("/auth/me");

    expect(response.status).toBe(401);
    expect(await db.session.count()).toBe(0);
  });

  it("extends an active session once it is past half its lifetime", async () => {
    let now = new Date();
    const app = buildTestApp({ now: () => now });
    const agent = request.agent(app);
    await agent.post("/auth/register").send(validRegistration);
    const original = (await db.session.findFirstOrThrow()).expiresAt;

    now = new Date(now.getTime() + 1 * DAY_MS);
    const early = await agent.get("/auth/me");
    expect(findSetCookie(early.headers, SESSION_COOKIE)).toBeUndefined();

    now = new Date(now.getTime() + 4 * DAY_MS); // day 5 of 7: less than half remains
    const late = await agent.get("/auth/me");

    expect(late.status).toBe(200);
    expect(findSetCookie(late.headers, SESSION_COOKIE)).toBeDefined();
    const renewed = (await db.session.findFirstOrThrow()).expiresAt;
    expect(renewed.getTime()).toBeGreaterThan(original.getTime());
  });
});

describe("POST /auth/logout", () => {
  it("revokes the session on the server, so a copied cookie stops working", async () => {
    const app = buildTestApp();
    const login = await request(app).post("/auth/register").send(validRegistration);
    const token = cookieValue(findSetCookie(login.headers, SESSION_COOKIE)!);
    const cookieHeader = `${SESSION_COOKIE}=${token}`;

    const logout = await request(app).post("/auth/logout").set("Cookie", cookieHeader);
    const replay = await request(app).get("/auth/me").set("Cookie", cookieHeader);

    expect(logout.status).toBe(204);
    expect(findSetCookie(logout.headers, SESSION_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(replay.status).toBe(401);
    expect(await db.session.count()).toBe(0);
  });

  it("succeeds when nobody is signed in", async () => {
    const response = await request(buildTestApp()).post("/auth/logout");

    expect(response.status).toBe(204);
  });
});

describe("admin authorization", () => {
  it("returns 401 to a visitor who is not signed in", async () => {
    const response = await request(buildTestApp()).get("/admin/session");

    expect(response.status).toBe(401);
    expect(errorCode(response.body)).toBe("UNAUTHENTICATED");
  });

  it("returns 403 to a signed-in customer", async () => {
    const agent = request.agent(buildTestApp());
    await agent.post("/auth/register").send(validRegistration);

    const response = await agent.get("/admin/session");

    expect(response.status).toBe(403);
    expect(errorCode(response.body)).toBe("FORBIDDEN");
  });

  it("guards admin paths that do not exist, so the route list is not revealed", async () => {
    const response = await request(buildTestApp()).get("/admin/anything-at-all");

    expect(response.status).toBe(401);
  });

  it("returns the profile to an administrator", async () => {
    await createUser({ email: "merchant@example.com", password: PASSWORD, role: "ADMIN" });
    const agent = request.agent(buildTestApp());
    await agent.post("/auth/login").send({ email: "merchant@example.com", password: PASSWORD });

    const response = await agent.get("/admin/session");

    expect(response.status).toBe(200);
    expect(authResponseSchema.parse(response.body).user.role).toBe("ADMIN");
  });

  it("applies a role change on the very next request", async () => {
    const admin = await createUser({ email: "merchant@example.com", password: PASSWORD, role: "ADMIN" });
    const agent = request.agent(buildTestApp());
    await agent.post("/auth/login").send({ email: "merchant@example.com", password: PASSWORD });

    await db.user.update({ where: { id: admin.id }, data: { role: "CUSTOMER" } });
    const response = await agent.get("/admin/session");

    expect(response.status).toBe(403);
  });
});

describe("cross-site request protection", () => {
  it("accepts a state-changing request from the storefront origin", async () => {
    const response = await request(buildTestApp())
      .post("/auth/register")
      .set("Origin", ALLOWED_ORIGIN)
      .send(validRegistration);

    expect(response.status).toBe(201);
  });

  it("rejects a state-changing request from another origin", async () => {
    const response = await request(buildTestApp())
      .post("/auth/register")
      .set("Origin", "https://evil.example")
      .send(validRegistration);

    expect(response.status).toBe(403);
    expect(await db.user.count()).toBe(0);
  });

  it("rejects a cross-site request that carries no Origin header", async () => {
    const response = await request(buildTestApp())
      .post("/auth/logout")
      .set("Sec-Fetch-Site", "cross-site");

    expect(response.status).toBe(403);
  });

  it("does not block safe requests from other origins", async () => {
    const response = await request(buildTestApp()).get("/auth/me").set("Origin", "https://evil.example");

    expect(response.status).toBe(401); // reached the route; refused only for lack of a session
  });
});

describe("credential rate limiting", () => {
  it("throttles repeated failed sign-ins and reports RATE_LIMITED", async () => {
    await createUser({ email: "ada@example.com", password: PASSWORD });
    const app = buildTestApp({ credentialRateLimit: { windowMs: 60_000, limit: 3 } });
    const attempt = () => request(app).post("/auth/login").send({ email: "ada@example.com", password: "wrong-guess-00" });

    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await attempt()).status);

    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  it("blocks even the correct password once the limit is reached", async () => {
    await createUser({ email: "ada@example.com", password: PASSWORD });
    const app = buildTestApp({ credentialRateLimit: { windowMs: 60_000, limit: 2 } });
    for (let i = 0; i < 2; i += 1) {
      await request(app).post("/auth/login").send({ email: "ada@example.com", password: "wrong-guess-00" });
    }

    const response = await request(app).post("/auth/login").send({ email: "ada@example.com", password: PASSWORD });

    expect(response.status).toBe(429);
    expect(errorCode(response.body)).toBe("RATE_LIMITED");
  });

  it("does not count successful sign-ins towards the limit", async () => {
    await createUser({ email: "ada@example.com", password: PASSWORD });
    const app = buildTestApp({ credentialRateLimit: { windowMs: 60_000, limit: 2 } });

    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      statuses.push(
        (await request(app).post("/auth/login").send({ email: "ada@example.com", password: PASSWORD })).status,
      );
    }

    expect(statuses).toEqual([200, 200, 200, 200]);
  });
});
