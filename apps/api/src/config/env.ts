import { z } from "zod";

const envSchema = z.object({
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
  /** Directory where uploaded product images are written (local-disk storage). */
  MEDIA_STORAGE_DIR: z.string().min(1).default("./storage/media"),
  /** Prefix that turns a stored image key into a browser URL. A path on the web origin, or a CDN URL. */
  MEDIA_BASE_URL: z
    .string()
    .regex(/^(\/|https:\/\/)\S*[^/]$/, "MEDIA_BASE_URL must start with / or https:// and not end with /")
    .default("/api/media"),
  /** How long a session lasts without activity. Active sessions are renewed. */
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  /**
   * Number of reverse proxies in front of the API (the Next.js proxy counts as one).
   * Needed so rate limiting sees the real client address rather than the proxy's.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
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
