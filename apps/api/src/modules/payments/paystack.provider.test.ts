import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { loadEnv } from "../../config/env";
import { PaymentProviderError } from "./payment-provider";
import { createPaystackProvider } from "./paystack.provider";

// A made-up key in the right shape. It is not a real credential.
const SECRET = "sk_test_0000000000000000000000000000000000000000";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function sign(body: string, key = SECRET): string {
  return createHmac("sha512", key).update(body).digest("hex");
}

const transaction = (overrides: Record<string, unknown> = {}) => ({
  id: 4099260516,
  status: "success",
  reference: "chp_abc123",
  amount: 615_000,
  currency: "NGN",
  gateway_response: "Successful",
  customer: { email: "ada@example.com" },
  authorization: { last4: "4081", bin: "408408" },
  ...overrides,
});

describe("Paystack: starting a payment", () => {
  it("sends the amount in kobo with the reference and callback, authenticated by the secret key", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, { status: true, data: { authorization_url: "https://checkout.paystack.com/abc", access_code: "abc", reference: "chp_abc123" } }),
    );
    const provider = createPaystackProvider(SECRET, fetchMock);

    const result = await provider.initialize({
      reference: "chp_abc123",
      email: "ada@example.com",
      amountMinor: 615_000,
      currency: "NGN",
      callbackUrl: "https://shop.example/checkout/complete",
    });

    expect(result).toEqual({ paymentUrl: "https://checkout.paystack.com/abc" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.paystack.co/transaction/initialize");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).authorization).toBe(`Bearer ${SECRET}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "ada@example.com",
      amount: 615_000,
      currency: "NGN",
      reference: "chp_abc123",
      callback_url: "https://shop.example/checkout/complete",
    });
  });

  it.each([
    ["an HTTP error", () => Promise.resolve(jsonResponse(401, { status: false, message: "Invalid key" }))],
    ["an unexpected body", () => Promise.resolve(jsonResponse(200, { status: true, data: {} }))],
    ["a network failure", () => Promise.reject(new TypeError("fetch failed"))],
  ])("raises a provider error on %s, without leaking the key", async (_label, respond) => {
    const provider = createPaystackProvider(SECRET, vi.fn<typeof fetch>().mockImplementation(respond));

    const attempt = provider.initialize({ reference: "r", email: "a@b.co", amountMinor: 100, currency: "NGN", callbackUrl: "https://x.example" });

    await expect(attempt).rejects.toBeInstanceOf(PaymentProviderError);
    await expect(attempt).rejects.not.toThrow(SECRET);
  });
});

describe("Paystack: verifying a payment", () => {
  const verifyWith = (data: Record<string, unknown>) =>
    createPaystackProvider(SECRET, vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { status: true, data }))).verify("chp_abc123");

  it("reports success with the amount and currency Paystack actually charged", async () => {
    expect(await verifyWith(transaction())).toEqual({ status: "success", amountMinor: 615_000, currency: "NGN", transactionId: "4099260516" });
  });

  it.each(["failed", "reversed"])("reports a %s transaction as failed", async (status) => {
    expect(await verifyWith(transaction({ status, gateway_response: "Declined" }))).toEqual({ status: "failed", reason: "Declined" });
  });

  it.each(["abandoned", "ongoing", "pending", "processing", "queued", "some-new-status"])(
    "treats %s as not finished, never as paid",
    async (status) => {
      expect(await verifyWith(transaction({ status }))).toEqual({ status: "pending" });
    },
  );

  it("refuses a response that describes a different transaction", async () => {
    await expect(verifyWith(transaction({ reference: "chp_other" }))).rejects.toBeInstanceOf(PaymentProviderError);
  });

  it("escapes the reference in the request path", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { status: true, data: transaction({ reference: "a/b?c" }) }));

    await createPaystackProvider(SECRET, fetchMock).verify("a/b?c");

    expect(fetchMock.mock.calls[0]![0]).toBe("https://api.paystack.co/transaction/verify/a%2Fb%3Fc");
  });
});

describe("Paystack: webhooks", () => {
  const provider = createPaystackProvider(SECRET);
  const body = JSON.stringify({ event: "charge.success", data: transaction() });

  it("accepts a body signed with the secret key (HMAC-SHA512) and extracts the settlement", () => {
    const event = provider.parseWebhook(Buffer.from(body), sign(body));

    expect(event).toMatchObject({
      dedupeKey: "paystack:charge.success:4099260516",
      type: "charge.success",
      reference: "chp_abc123",
      state: { status: "success", amountMinor: 615_000, currency: "NGN", transactionId: "4099260516" },
    });
  });

  it.each([
    ["a signature made with a different key", sign(body, "sk_test_someoneelse")],
    ["a signature for a different body", sign(`${body} `)],
    ["a truncated signature", sign(body).slice(0, 64)],
    ["no signature", undefined],
    ["a non-hex signature", "zz".repeat(64)],
  ])("rejects %s", (_label, signature) => {
    expect(provider.parseWebhook(Buffer.from(body), signature)).toBeNull();
  });

  it("keeps card and customer details out of the stored summary", () => {
    const event = provider.parseWebhook(Buffer.from(body), sign(body))!;

    const summary = JSON.stringify(event.summary);
    expect(summary).not.toContain("4081");
    expect(summary).not.toContain("ada@example.com");
  });

  it("records other event types without treating them as a settlement", () => {
    const other = JSON.stringify({ event: "transfer.success", data: { id: 7, reference: "trf_1" } });

    expect(provider.parseWebhook(Buffer.from(other), sign(other))).toMatchObject({ type: "transfer.success", state: null });
  });

  it("rejects a correctly signed body that is not valid JSON", () => {
    expect(provider.parseWebhook(Buffer.from("not json"), sign("not json"))).toBeNull();
  });
});

describe("payment configuration", () => {
  const base = { DATABASE_URL: "postgresql://u:p@localhost:5433/db" };

  it("accepts a test key and treats an empty value as unset", () => {
    expect(loadEnv({ ...base, PAYSTACK_SECRET_KEY: SECRET }).PAYSTACK_SECRET_KEY).toBe(SECRET);
    expect(loadEnv({ ...base, PAYSTACK_SECRET_KEY: "" }).PAYSTACK_SECRET_KEY).toBeUndefined();
  });

  it("refuses a live key, and does not echo it", () => {
    const live = ["sk", "live", "1234567890abcdef"].join("_");

    expect(() => loadEnv({ ...base, PAYSTACK_SECRET_KEY: live })).toThrowError(/live keys are refused/);
    try {
      loadEnv({ ...base, PAYSTACK_SECRET_KEY: live });
    } catch (error) {
      expect((error as Error).message).not.toContain(live);
    }
  });

  it("will not start in production on the simulated provider unless explicitly allowed", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "production" })).toThrowError(/PAYSTACK_SECRET_KEY/);
    expect(loadEnv({ ...base, NODE_ENV: "production", ALLOW_SIMULATED_PAYMENTS: "true" }).ALLOW_SIMULATED_PAYMENTS).toBe(true);
    expect(loadEnv({ ...base, NODE_ENV: "production", PAYSTACK_SECRET_KEY: SECRET }).NODE_ENV).toBe("production");
  });
});
