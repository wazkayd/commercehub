import { z } from "zod";

const envSchema = z
  .object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((value) => /^postgres(ql)?:\/\//.test(value), "DATABASE_URL must be a postgresql:// URL"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url()).min(1, "CORS_ORIGINS must list at least one origin")),
  STORE_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/, "STORE_CURRENCY must be a 3-letter ISO 4217 code")
    .default("NGN"),
  /** IANA time zone the store reports in. Sales are grouped into days at midnight here. */
  STORE_TIME_ZONE: z
    .string()
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "STORE_TIME_ZONE must be an IANA time zone such as Africa/Lagos")
    .default("Africa/Lagos"),
  /**
   * Where uploaded product images are kept. `disk` writes to MEDIA_STORAGE_DIR; `database`
   * keeps them in PostgreSQL, for hosts whose disk does not survive a restart.
   */
  MEDIA_STORAGE: z.enum(["disk", "database"]).default("disk"),
  /** Directory where uploaded product images are written (local-disk storage). */
  MEDIA_STORAGE_DIR: z.string().min(1).default("./storage/media"),
  /** Prefix that turns a stored image key into a browser URL. A path on the web origin, or a CDN URL. */
  MEDIA_BASE_URL: z
    .string()
    .regex(/^(\/|https:\/\/)\S*[^/]$/, "MEDIA_BASE_URL must start with / or https:// and not end with /")
    .default("/api/media"),
  /** Public address of the web app. Payment providers send customers back here. */
  WEB_BASE_URL: z.url().regex(/[^/]$/, "WEB_BASE_URL must not end with /").default("http://localhost:3000"),
  /**
   * Paystack secret key. Leave unset to use the simulated payment provider.
   * Only test keys are accepted: this is a showcase and must never take real money.
   */
  PAYSTACK_SECRET_KEY: z.preprocess(
    // An empty line in a .env file means "not set".
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^sk_test_[A-Za-z0-9]+$/, "must be a Paystack test key (sk_test_...); live keys are refused")
      .optional(),
  ),
  /** Explicit opt-in to run a deployed demo on the simulated provider. */
  ALLOW_SIMULATED_PAYMENTS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /**
   * Offers visitors a read-only look around the merchant workspace without a password.
   * For a public showcase only: it shows the store's orders and sales, with personal details masked.
   */
  DEMO_ACCESS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /** How long a session lasts without activity. Active sessions are renewed. */
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  /**
   * Number of reverse proxies in front of the API (the Next.js proxy counts as one).
   * Needed so rate limiting sees the real client address rather than the proxy's.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  })
  .superRefine((env, ctx) => {
    // The simulated provider lets anyone mark a payment "successful", which is only
    // acceptable where no real order depends on it.
    if (env.NODE_ENV === "production" && !env.PAYSTACK_SECRET_KEY && !env.ALLOW_SIMULATED_PAYMENTS) {
      ctx.addIssue({
        code: "custom",
        path: ["PAYSTACK_SECRET_KEY"],
        message: "is required in production (or set ALLOW_SIMULATED_PAYMENTS=true for a demo that takes no payments)",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export class InvalidEnvError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "InvalidEnvError";
  }
}

/**
 * Validates configuration once at startup so a misconfigured deployment fails fast
 * with a readable message instead of failing later on the first request.
 * Error messages name the variable but never echo its value (it may be a secret).
 */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new InvalidEnvError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }
  return result.data;
}
