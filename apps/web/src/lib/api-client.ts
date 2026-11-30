import { apiErrorSchema, type ErrorCode, type FieldIssue } from "@commercehub/contracts";
import type { z } from "zod";

/** A failed API call, already translated into something the UI can show. */
export class ApiRequestError extends Error {
  constructor(
    readonly code: ErrorCode | "NETWORK_ERROR",
    message: string,
    readonly issues: FieldIssue[] = [],
  ) {
    super(message);
    this.name = "ApiRequestError";
  }

  /** First message per field, keyed by field path, for inline form errors. */
  fieldErrors(): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const issue of this.issues) errors[issue.path] ??= issue.message;
    return errors;
  }
}

interface RequestOptions<Schema extends z.ZodType | undefined> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** A plain value is sent as JSON; a FormData (file upload) is sent as multipart. */
  body?: unknown;
  /** When given, the response body is validated against the contract before use. */
  schema?: Schema;
}

/**
 * Browser-side API call through the same-origin `/api` proxy, so the session cookie is sent
 * automatically. Every failure becomes an `ApiRequestError`.
 */
export async function apiRequest<Schema extends z.ZodType | undefined = undefined>(
  path: string,
  options: RequestOptions<Schema> = {},
): Promise<Schema extends z.ZodType ? z.infer<Schema> : void> {
  let response: Response;
  try {
    const isForm = options.body instanceof FormData;
    response = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      // For FormData the browser sets the multipart content type and boundary itself.
      headers: options.body === undefined || isForm ? undefined : { "content-type": "application/json" },
      body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiRequestError("NETWORK_ERROR", "We could not reach the server. Check your connection and try again.");
  }

  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(await response.json().catch(() => null));
    if (parsed.success) {
      const { code, message, issues } = parsed.data.error;
      throw new ApiRequestError(code, message, issues);
    }
    throw new ApiRequestError("INTERNAL_ERROR", "Something went wrong. Please try again.");
  }

  type Result = Schema extends z.ZodType ? z.infer<Schema> : void;
  if (!options.schema) return undefined as Result;
  return options.schema.parse(await response.json()) as Result;
}
