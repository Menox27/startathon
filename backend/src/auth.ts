import type { Role } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { redis } from "./db.js";
import { fail } from "./http.js";

export const COOKIE_NAME = "campus_session";
/** Same as the token lifetime: a revoked session never needs to be remembered longer than the token is valid. */
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

/** `jti` identifies one login session so that logout can revoke exactly that token. */
export type SessionUser = { sub: string; role: Role; jti: string; iat?: number };

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: SessionUser;
    user: SessionUser;
  }
}

const revokedKey = (jti: string) => `revoked:${jti}`;

export async function isRevoked(jti: string) {
  return (await redis.exists(revokedKey(jti))) === 1;
}

export async function revokeSession(jti: string) {
  await redis.set(revokedKey(jti), "1", "EX", SESSION_TTL_SECONDS);
}

const sessionsEndedKey = (userId: string) => `sessions-ended:${userId}`;

/** Ends every session of a user that was issued before now (used when the account is deleted). */
export async function endAllSessions(userId: string) {
  await redis.set(sessionsEndedKey(userId), String(Date.now()), "EX", SESSION_TTL_SECONDS);
}

/**
 * True when this token must no longer be accepted: its own session was revoked (logout),
 * or all sessions of the user were ended after the token was issued. iat has one-second precision,
 * so a token issued in the same second as the ending is treated as ended too (harmless).
 */
export async function isSessionEnded(user: { sub: string; jti?: string; iat?: number }) {
  if (!user.jti || (await isRevoked(user.jti))) return true;
  const endedAt = Number(await redis.get(sessionsEndedKey(user.sub)));
  return endedAt > 0 && (user.iat ?? 0) * 1000 <= endedAt;
}

export async function authenticate(req: FastifyRequest) {
  await req.jwtVerify(); // reads the HttpOnly cookie, throws 401 when missing/invalid
  if (await isSessionEnded(req.user)) fail(401, "Session ended, please sign in again");
}
