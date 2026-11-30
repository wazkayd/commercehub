/**
 * The seam between CommerceHub and whoever moves the money. Order logic depends only on
 * this interface, so it can be exercised with a simulated provider and run against
 * Paystack without change.
 */
export interface PaymentProvider {
  readonly name: string;

  /** Registers the payment with the provider and returns the page the customer pays on. */
  initialize(input: InitializePaymentInput): Promise<{ paymentUrl: string }>;

  /** Asks the provider, server to server, what actually happened to a payment. */
  verify(reference: string): Promise<ProviderPaymentState>;

  /**
   * Authenticates and decodes a webhook delivery. Returns null when the signature does not
   * match, in which case nothing in the body may be believed or acted on.
   */
  parseWebhook(rawBody: Buffer, signature: string | undefined): ProviderWebhookEvent | null;
}

export interface InitializePaymentInput {
  reference: string;
  email: string;
  amountMinor: number;
  currency: string;
  /** Where the provider sends the browser afterwards. Arriving there proves nothing about payment. */
  callbackUrl: string;
}

export type ProviderPaymentState =
  | { status: "success"; amountMinor: number; currency: string; transactionId: string }
  | { status: "failed"; reason: string }
  /** Not finished: still in progress, or the customer has not completed it yet. */
  | { status: "pending" };

export interface ProviderWebhookEvent {
  /** Stable identifier for this event, used to recognise a redelivery. */
  dedupeKey: string;
  type: string;
  reference: string | null;
  /** Present when the event settles a payment; null for events we only record. */
  state: ProviderPaymentState | null;
  /** Non-sensitive fields kept as a receipt. No card or customer details. */
  summary: Record<string, string | number | null>;
}

export class PaymentProviderError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PaymentProviderError";
  }
}
