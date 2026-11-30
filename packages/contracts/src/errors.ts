import { z } from "zod";

/**
 * Every non-2xx API response uses this envelope, so clients handle failures in one place.
 * `code` is a stable machine-readable identifier; `message` is safe to show to a user.
 */
export const errorCodeSchema = z.enum([
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_ERROR",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const fieldIssueSchema = z.object({
  /** Dot-separated path to the offending field, e.g. `items.0.quantity`. */
  path: z.string(),
  message: z.string(),
});
export type FieldIssue = z.infer<typeof fieldIssueSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    /** Present for VALIDATION_FAILED. */
    issues: z.array(fieldIssueSchema).optional(),
    /** Correlates the response with server logs. */
    requestId: z.string().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
