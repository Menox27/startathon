import { createHmac, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { authenticate, COOKIE_NAME, revokeSession, SESSION_TTL_SECONDS, type SessionUser } from "../core/auth.js";
import { prisma } from "../core/db.js";
import { env } from "../core/env.js";
import { fail } from "../core/http.js";
import { PERSONAS, type PersonaKey } from "../core/personas.js";

const cookieOptions = {
  path: "/",
  httpOnly: true,
  // Frontend and API live on different sites in production (Vercel + API host).
  sameSite: env.NODE_ENV === "production" ? ("none" as const) : ("lax" as const),
  secure: env.NODE_ENV === "production",
  maxAge: 60 * 60 * 8,
};

const personaKeys = Object.keys(PERSONAS) as [PersonaKey, ...PersonaKey[]];

/** Keyed hash of a university ID: the deleted-identity list cannot be read back to IDs without the server secret. */
export const identityHash = (uniId: string) => createHmac("sha256", env.JWT_SECRET).update(uniId.toLowerCase()).digest("hex");

/** Sets the session cookie for a mock-SSO profile and returns the user. */
async function mockSignIn(reply: FastifyReply, profile: (typeof PERSONAS)[PersonaKey]) {
  // A deleted person may not get a fresh account under the same university ID.
  if (await prisma.deletedIdentity.findUnique({ where: { idHash: identityHash(profile.uniId) } })) {
    fail(403, "This account was deleted and can't be used again.");
  }
  // The IdP is the source of truth: name, role and faculty are synced on every login and never editable in the app.
  const user = await prisma.user.upsert({ where: { uniId: profile.uniId }, update: profile, create: profile });
  const token = await reply.jwtSign({ sub: user.id, role: user.role, jti: randomUUID() }, { expiresIn: "8h" });
  reply.setCookie(COOKIE_NAME, token, cookieOptions);
  return { user };
}

export async function authRoutes(app: FastifyInstance) {
  /** Mock university SSO: the IdP asserts identity, we provision the account just in time. */
  app.post("/api/auth/mock-sso", async (req, reply) => {
    if (env.ENABLE_MOCK_SSO !== "true") fail(404, "Not found");
    const { persona } = z.object({ persona: z.enum(personaKeys) }).parse(req.body);
    return mockSignIn(reply, PERSONAS[persona]);
  });

  /** Demo K-number login: looks the number up in the fictional demo accounts only. */
  app.post("/api/auth/k-number", async (req, reply) => {
    if (env.ENABLE_MOCK_SSO !== "true") fail(404, "Not found");
    const { kNumber } = z.object({ kNumber: z.string().trim().min(3).max(20) }).parse(req.body);
    const key = personaKeys.find((k) => PERSONAS[k].uniId.toLowerCase() === kNumber.toLowerCase());
    if (!key) fail(404, "Unknown demo K-number");
    return mockSignIn(reply, PERSONAS[key]);
  });

  app.get("/api/auth/me", { onRequest: authenticate }, async (req) => {
    const user = await prisma.user.findUnique({ where: { id: req.user.sub } });
    if (!user) fail(401, "Unknown user");
    return { user };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    // Revoke the session server-side: a copied cookie stops working at once, not at expiry.
    let session: SessionUser | undefined;
    try {
      session = await req.jwtVerify<SessionUser>();
    } catch {
      session = undefined; // no valid session cookie: nothing to revoke
    }
    // A failed revocation (e.g. Redis down) is an error, not a success: the cookie stays, so the student is not told they are signed out while the token still works.
    if (session?.jti) {
      await revokeSession(session.jti);
      app.io.in(`session:${session.jti}`).disconnectSockets(true);
    }
    reply.clearCookie(COOKIE_NAME, cookieOptions);
    return { ok: true };
  });

  /** Login options for the mock SSO screen. */
  app.get("/api/auth/personas", async () => {
    if (env.ENABLE_MOCK_SSO !== "true") fail(404, "Not found");
    return { personas: Object.entries(PERSONAS).map(([key, p]) => ({ key, ...p })) };
  });
}
