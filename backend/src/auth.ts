import type { Role } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { redis } from "./db.js";
import { fail } from "./http.js";

export const COOKIE_NAME = "campus_session";
/** Same as the token lifetime: a revoked session never needs to be remembered longer than the token is valid. */
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

/** `jti` identifies one login session so that logout can revoke exactly that token. */
export type SessionUser = { sub: string; role: Role; jti: string };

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

export async function authenticate(req: FastifyRequest) {
  await req.jwtVerify(); // reads the HttpOnly cookie, throws 401 when missing/invalid
  if (!req.user.jti || (await isRevoked(req.user.jti))) fail(401, "Session ended, please sign in again");
}
