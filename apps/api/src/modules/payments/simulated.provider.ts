import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  InitializePaymentInput,
  PaymentProvider,
  ProviderPaymentState,
  ProviderWebhookEvent,
} from "./payment-provider";

interface SimulatedPayment extends InitializePaymentInput {
  state: ProviderPaymentState;
}

export interface SimulatedProvider extends PaymentProvider {
  /** Details for the stand-in payment page. Undefined for an unknown reference. */
  describe(reference: string): InitializePaymentInput | undefined;
  /** Records what the "customer" chose on the stand-in payment page. */
  decide(reference: string, outcome: "success" | "failure"): string | undefined;
  /** Builds a correctly signed webhook body, as the real provider would send. */
  signWebhook(body: string): string;
}

/**
 * A stand-in payment provider for local development, tests and the public demo.
 * No money moves. It behaves like a real provider from the order logic's point of view:
 * a payment page the customer is sent to, server-side verification and signed webhooks.
 * State lives in memory, so a pending simulated payment does not survive an API restart.
 */
export function createSimulatedProvider(options: { webBaseUrl: string; signingSecret: string }): SimulatedProvider {
  const payments = new Map<string, SimulatedPayment>();
  const sign = (body: string | Buffer) => createHmac("sha512", options.signingSecret).update(body).digest("hex");

  return {
    name: "simulated",

    async initialize(input) {
      payments.set(input.reference, { ...input, state: { status: "pending" } });
      return { paymentUrl: `${options.webBaseUrl}/checkout/simulated-payment?reference=${encodeURIComponent(input.reference)}` };
    },

    async verify(reference) {
      return payments.get(reference)?.state ?? { status: "pending" };
    },

    describe(reference) {
      const payment = payments.get(reference);
      if (!payment) return undefined;
      const { state: _state, ...details } = payment;
      return details;
    },

    decide(reference, outcome) {
      const payment = payments.get(reference);
      if (!payment) return undefined;
      // A decided payment stays decided, like a real transaction.
      if (payment.state.status === "pending") {
        payment.state =
          outcome === "success"
            ? { status: "success", amountMinor: payment.amountMinor, currency: payment.currency, transactionId: `sim_${reference}` }
            : { status: "failed", reason: "Declined on the simulated payment page" };
      }
      return `${payment.callbackUrl}?reference=${encodeURIComponent(reference)}`;
    },

    signWebhook: sign,

    parseWebhook(rawBody: Buffer, signature: string | undefined): ProviderWebhookEvent | null {
      const expected = Buffer.from(sign(rawBody), "hex");
      const received = Buffer.from(signature ?? "", "hex");
      if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

      try {
        const event = JSON.parse(rawBody.toString("utf8")) as {
          id: string;
          type: string;
          reference: string;
          amountMinor?: number;
          currency?: string;
        };
        const settles = event.type === "charge.success" && typeof event.amountMinor === "number" && typeof event.currency === "string";
        return {
          dedupeKey: `simulated:${event.type}:${event.id}`,
          type: event.type,
          reference: event.reference ?? null,
          state: settles
            ? { status: "success", amountMinor: event.amountMinor!, currency: event.currency!, transactionId: `sim_${event.id}` }
            : null,
          summary: { event: event.type, reference: event.reference ?? null, amount: event.amountMinor ?? null },
        };
      } catch {
        return null;
      }
    },
  };
}
