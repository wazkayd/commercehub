import type { Request } from "express";
import type { z } from "zod";

/** Parses `req.body` against a contract schema. A ZodError becomes VALIDATION_FAILED in the error handler. */
export function parseBody<Schema extends z.ZodType>(schema: Schema, req: Request): z.infer<Schema> {
  return schema.parse(req.body ?? {});
}
