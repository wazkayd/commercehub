import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  PaymentProviderError,
  type InitializePaymentInput,
  type PaymentProvider,
  type ProviderPaymentState,
  type ProviderWebhookEvent,
} from "./payment-provider";

const PAYSTACK_API = "https://api.paystack.co";
const REQUEST_TIMEOUT_MS = 10_000;

const initializeResponseSchema = z.object({
  status: z.literal(true),
  data: z.object({ authorization_url: z.url() }),
});

const transactionSchema = z.object({
  id: z.union([z.number(), z.string()]),
  status: z.string(),
  reference: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  gateway_response: z.string().nullish(),
});

const verifyResponseSchema = z.object({ status: z.literal(true), data: transactionSchema });

const webhookSchema = z.object({
  event: z.string(),
  data: z.looseObject({ id: z.union([z.number(), z.string()]).optional(), reference: z.string().optional() }),
});

/** Maps Paystack's transaction status onto the three outcomes the order logic understands. */
function toState(transaction: z.infer<typeof transactionSchema>): ProviderPaymentState {
  switch (transaction.status) {
    case "success":
      return {
        status: "success",
        amountMinor: transaction.amount,
        currency: transaction.currency,
        transactionId: String(transaction.id),
      };
    case "failed":
    case "reversed":
      return { status: "failed", reason: transaction.gateway_response ?? transaction.status };
    // "abandoned", "ongoing", "pending", "processing", "queued": no final answer yet.
    default:
      return { status: "pending" };
  }
}

/**
 * Paystack adapter. Amounts are already in kobo on both sides, so nothing is converted.
 * The secret key authenticates API calls and signs webhooks; it is never logged.
 */
export function createPaystackProvider(secretKey: string, fetchImpl: typeof fetch = fetch): PaymentProvider {
  async function call(path: string, init: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(`${PAYSTACK_API}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${secretKey}`, "content-type": "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new PaymentProviderError("Could not reach Paystack", { cause: error });
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      // Paystack answers 400 for a reference it has never seen; callers treat that as "not paid".
      throw new PaymentProviderError(`Paystack responded with HTTP ${response.status}`);
    }
    return body;
  }

  return {
    name: "paystack",

    async initialize(input: InitializePaymentInput) {
      const body = await call("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email: input.email,
          amount: input.amountMinor,
          currency: input.currency,
          reference: input.reference,
          callback_url: input.callbackUrl,
        }),
      });
      const parsed = initializeResponseSchema.safeParse(body);
      if (!parsed.success) throw new PaymentProviderError("Unexpected response from Paystack when starting a payment");
      return { paymentUrl: parsed.data.data.authorization_url };
    },

    async verify(reference: string) {
      const body = await call(`/transaction/verify/${encodeURIComponent(reference)}`, { method: "GET" });
      const parsed = verifyResponseSchema.safeParse(body);
      if (!parsed.success) throw new PaymentProviderError("Unexpected response from Paystack when verifying a payment");
      // Guard against a response for some other transaction being accepted for this one.
      if (parsed.data.data.reference !== reference) throw new PaymentProviderError("Paystack returned a different transaction");
      return toState(parsed.data.data);
    },

    parseWebhook(rawBody: Buffer, signature: string | undefined): ProviderWebhookEvent | null {
      // Paystack signs the exact bytes it sent with HMAC-SHA512 keyed by the secret key.
      // The comparison is constant-time so the expected value cannot be guessed byte by byte.
      const expected = createHmac("sha512", secretKey).update(rawBody).digest();
      const received = Buffer.from(signature ?? "", "hex");
      if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

      let json: unknown;
      try {
        json = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return null;
      }
      const envelope = webhookSchema.safeParse(json);
      if (!envelope.success) return null;

      const { event, data } = envelope.data;
      const transaction = transactionSchema.safeParse(data);
      const settles = event === "charge.success" && transaction.success;

      return {
        dedupeKey: `paystack:${event}:${data.id ?? data.reference ?? "unknown"}`,
        type: event,
        reference: data.reference ?? null,
        state: settles ? toState(transaction.data) : null,
        summary: transaction.success
          ? {
              event,
              reference: transaction.data.reference,
              status: transaction.data.status,
              amount: transaction.data.amount,
              currency: transaction.data.currency,
              transactionId: String(transaction.data.id),
            }
          : { event, reference: data.reference ?? null },
      };
    },
  };
}
