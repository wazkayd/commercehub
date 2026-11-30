import type { ErrorCode, FieldIssue } from "@commercehub/contracts";

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

/**
 * An error whose message is safe to return to the client.
 * Anything else that reaches the error handler is reported as a generic INTERNAL_ERROR.
 */
export class HttpError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly issues?: FieldIssue[],
  ) {
    super(message);
    this.name = "HttpError";
    this.status = STATUS_BY_CODE[code];
  }

  static notFound(message = "Resource not found"): HttpError {
    return new HttpError("NOT_FOUND", message);
  }

  static validation(issues: FieldIssue[], message = "Request validation failed"): HttpError {
    return new HttpError("VALIDATION_FAILED", message, issues);
  }
}
