import { createHash, randomBytes } from "node:crypto";
import type { User } from "@commercehub/contracts";
import type { PrismaClient } from "../../lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ResolvedSession {
  sessionId: string;
  user: User;
  expiresAt: Date;
  /** True when this request extended the session, so the cookie must be re-issued. */
  renewed: boolean;
}

export interface IssuedSession {
  /** The raw token. It exists only here and in the browser cookie; it is never stored or logged. */
  token: string;
  expiresAt: Date;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSessionService(db: PrismaClient, options: { ttlDays: number; now?: () => Date }) {
  const ttlMs = options.ttlDays * DAY_MS;
  const now = options.now ?? (() => new Date());

  return {
    /** Always issues a brand-new token, so a pre-login token can never become an authenticated one. */
    async create(userId: string): Promise<IssuedSession> {
      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(now().getTime() + ttlMs);
      await db.session.create({ data: { tokenHash: hashToken(token), userId, expiresAt } });
      return { token, expiresAt };
    },

    async resolve(token: string): Promise<ResolvedSession | null> {
      const session = await db.session.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: true },
      });
      if (!session) return null;

      const current = now().getTime();
      if (session.expiresAt.getTime() <= current) {
        await db.session.deleteMany({ where: { id: session.id } });
        return null;
      }

      // Sliding expiry: extend once less than half the lifetime remains. Writing on every
      // request would be wasteful; this costs at most one write per half-lifetime.
      let expiresAt = session.expiresAt;
      let renewed = false;
      if (expiresAt.getTime() - current < ttlMs / 2) {
        expiresAt = new Date(current + ttlMs);
        await db.session.update({ where: { id: session.id }, data: { expiresAt } });
        renewed = true;
      }

      const { id, email, name, role } = session.user;
      return { sessionId: session.id, user: { id, email, name, role }, expiresAt, renewed };
    },

    async revoke(sessionId: string): Promise<void> {
      await db.session.deleteMany({ where: { id: sessionId } });
    },

    /** Housekeeping for a scheduled job; expired sessions are also removed lazily on use. */
    async deleteExpired(): Promise<number> {
      const result = await db.session.deleteMany({ where: { expiresAt: { lte: now() } } });
      return result.count;
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
