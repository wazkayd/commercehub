import type { CookieOptions, Response } from "express";

export interface SessionCookieConfig {
  name: string;
  secure: boolean;
}

/**
 * In production the cookie uses the `__Host-` prefix: browsers then refuse it unless it is
 * Secure, has Path=/ and no Domain, which stops a sibling subdomain from overwriting it.
 */
export function sessionCookieConfig(nodeEnv: string): SessionCookieConfig {
  const secure = nodeEnv === "production";
  return { name: secure ? "__Host-ch_session" : "ch_session", secure };
}

function baseOptions(config: SessionCookieConfig): CookieOptions {
  return {
    httpOnly: true, // not readable from JavaScript, so XSS cannot steal the token
    secure: config.secure,
    sameSite: "lax", // not sent on cross-site POSTs; first line of CSRF defence
    path: "/",
  };
}

export function setSessionCookie(res: Response, config: SessionCookieConfig, token: string, expiresAt: Date): void {
  res.cookie(config.name, token, { ...baseOptions(config), expires: expiresAt });
}

export function clearSessionCookie(res: Response, config: SessionCookieConfig): void {
  res.clearCookie(config.name, baseOptions(config));
}
