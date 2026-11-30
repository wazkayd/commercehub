import { z } from "zod";

/** `GET /health/live`: the process is up. Does not touch dependencies. */
export const livenessResponseSchema = z.object({
  status: z.literal("ok"),
});
export type LivenessResponse = z.infer<typeof livenessResponseSchema>;

export const dependencyStatusSchema = z.enum(["up", "down"]);
export type DependencyStatus = z.infer<typeof dependencyStatusSchema>;

/** `GET /health/ready`: 200 when every dependency is up, 503 otherwise. */
export const readinessResponseSchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  checks: z.object({
    database: dependencyStatusSchema,
  }),
});
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
