import { z } from "zod";

/** DEMO_VIEWER is a read-only look around the merchant workspace, offered on a public showcase. */
export const userRoleSchema = z.enum(["CUSTOMER", "ADMIN", "DEMO_VIEWER"]);
export type UserRole = z.infer<typeof userRoleSchema>;

/** The only user fields the API ever returns. Password hashes never leave the server. */
export const userSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
  role: userRoleSchema,
});
export type User = z.infer<typeof userSchema>;

/** Whether this store offers the read-only merchant demo. */
export const demoAccessSchema = z.object({ enabled: z.boolean() });
export type DemoAccess = z.infer<typeof demoAccessSchema>;

export const PASSWORD_MIN_LENGTH = 10;
/** Upper bound stops very long inputs being used to exhaust the password hasher. */
export const PASSWORD_MAX_LENGTH = 128;

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address").max(254, "Email address is too long"));

export const registerRequestSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80, "Name must be 80 characters or fewer"),
  email: emailSchema,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH, `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer`),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  // No length rules on sign-in: a wrong password is reported the same way whatever its shape.
  password: z.string().min(1, "Enter your password").max(PASSWORD_MAX_LENGTH, "Incorrect email or password"),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** Response of register, login, `GET /auth/me` and `GET /admin/session`. */
export const authResponseSchema = z.object({
  user: userSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;
