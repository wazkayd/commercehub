import type { Request } from "express";
import { z } from "zod";
import { HttpError } from "./errors";

/** Parses `req.body` against a contract schema. A ZodError becomes VALIDATION_FAILED in the error handler. */
export function parseBody<Schema extends z.ZodType>(schema: Schema, req: Request): z.infer<Schema> {
  return schema.parse(req.body ?? {});
}

export function parseQuery<Schema extends z.ZodType>(schema: Schema, req: Request): z.infer<Schema> {
  return schema.parse(req.query);
}

const uuidSchema = z.uuid();

/**
 * Reads a UUID route parameter. A malformed id cannot match any row, so it is reported as
 * NOT_FOUND rather than letting the database reject the query with a 500.
 */
export function uuidParam(req: Request, name: string): string {
  const parsed = uuidSchema.safeParse(req.params[name]);
  if (!parsed.success) throw HttpError.notFound();
  return parsed.data;
}
