import type { LoginRequest, RegisterRequest, User } from "@commercehub/contracts";
import { Prisma } from "../../generated/prisma/client";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "./password";

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export function createIdentityService(db: PrismaClient) {
  return {
    /** Public registration always creates a CUSTOMER. The role is never taken from the request. */
    async register(input: RegisterRequest): Promise<User> {
      const passwordHash = await hashPassword(input.password);
      try {
        const user = await db.user.create({
          data: { email: input.email, name: input.name, passwordHash, role: "CUSTOMER" },
          select: { id: true, email: true, name: true, role: true },
        });
        return user;
      } catch (error) {
        // Rely on the unique index rather than a prior lookup, so two simultaneous
        // registrations for one email cannot both succeed.
        if (isUniqueViolation(error)) {
          throw new HttpError("CONFLICT", "An account with this email already exists", [
            { path: "email", message: "An account with this email already exists" },
          ]);
        }
        throw error;
      }
    },

    /** One message for "no such account" and "wrong password", so sign-in cannot be used to find accounts. */
    async verifyCredentials(input: LoginRequest): Promise<User> {
      const user = await db.user.findUnique({ where: { email: input.email } });

      if (!user) {
        await verifyAgainstDummy(input.password);
        throw new HttpError("UNAUTHENTICATED", "Incorrect email or password");
      }
      if (!(await verifyPassword(user.passwordHash, input.password))) {
        throw new HttpError("UNAUTHENTICATED", "Incorrect email or password");
      }

      return { id: user.id, email: user.email, name: user.name, role: user.role };
    },
  };
}

export type IdentityService = ReturnType<typeof createIdentityService>;
