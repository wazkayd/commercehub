import type { ApiError } from "@commercehub/contracts";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "./errors";

/** Errors raised by body-parser / Express itself carry a numeric status and an `expose` flag. */
function isClientHttpError(error: unknown): error is { status: number; message: string; type?: string } {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { status?: unknown; expose?: unknown };
  return (
    typeof candidate.status === "number" &&
    candidate.status >= 400 &&
    candidate.status < 500 &&
    candidate.expose === true
  );
}

function toHttpError(error: unknown): HttpError | undefined {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) {
    return HttpError.validation(
      error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    );
  }
  if (typeof error === "object" && error !== null && (error as { status?: unknown }).status === 404) {
    // e.g. a missing file under /media, reported by the static file handler
    return HttpError.notFound();
  }
  if (isClientHttpError(error)) {
    // Malformed JSON, payload too large, and similar: report as a validation failure
    // without echoing parser internals.
    const message = error.type === "entity.too.large" ? "Request body is too large" : "Malformed request";
    return new HttpError("VALIDATION_FAILED", message);
  }
  return undefined;
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(HttpError.notFound(`No route for ${req.method} ${req.path}`));
};

/**
 * Converts every failure into the shared error envelope.
 * Unknown errors are logged in full but never described to the client.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = typeof req.id === "string" ? req.id : undefined;
  const known = toHttpError(error);

  if (!known) {
    req.log.error({ err: error }, "Unhandled error");
  }

  const body: ApiError = {
    error: {
      code: known?.code ?? "INTERNAL_ERROR",
      message: known?.message ?? "Something went wrong. Please try again.",
      ...(known?.issues ? { issues: known.issues } : {}),
      ...(requestId ? { requestId } : {}),
    },
  };

  res.status(known?.status ?? 500).json(body);
};
