import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../core/db.js";
import { minAgeFromBirthYear } from "../domain/matching.js";
import { blockedIdsFor } from "../domain/dm-rules.js";
import { fail } from "../core/http.js";
import { INTERESTS, LANGUAGE_CODES, LANGUAGE_LEVELS } from "../core/personas.js";

/** Minimum age to use the app at all (Art. 8 DSGVO). */
const MIN_AGE = 16;
/** Under this age matching and DMs with strangers stay off. */
const MATCHING_MIN_AGE = 18;

const onboardingSchema = z
  .object({
    birthYear: z.number().int().min(1900),
    // Zero-width and other invisible format characters are stripped before the length check.
    program: z
      .string()
      .transform((s) => s.replace(/\p{Cf}/gu, "").trim())
      .pipe(z.string().min(2).max(80)),
    interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length),
    languages: z
      .array(z.object({ code: z.enum(LANGUAGE_CODES), level: z.enum(LANGUAGE_LEVELS) }))
      .min(1)
      .max(10)
      .refine((langs) => new Set(langs.map((l) => l.code)).size === langs.length, "Each language may only be listed once."),
    matchingOptIn: z.boolean(),
    termsAccepted: z.literal(true),
  })
  .strict();

/** Directory search for DMs and private-group invites. Needs a query, so it can't dump all users. */
export async function userRoutes(app: FastifyInstance) {
  app.get("/api/users", async (req) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(50) }).parse(req.query);
    const hidden = [req.user.sub, ...(await blockedIdsFor(req.user.sub))];
    const users = await prisma.user.findMany({
      where: { id: { notIn: hidden }, fullName: { contains: q, mode: "insensitive" } },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: "asc" },
      take: 10,
    });
    return { users };
  });

  /** The only profile field users edit themselves; drives recommendations. */
  app.patch("/api/users/me/interests", async (req) => {
    const { interests } = z.object({ interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length) }).strict().parse(req.body);
    const user = await prisma.user.update({ where: { id: req.user.sub }, data: { interests: [...new Set(interests)] } });
    return { user };
  });

  /** Matching opt-in. Withdrawing takes effect at once: suggestions are hidden on read, not on the next batch. */
  app.patch("/api/users/me/matching", async (req) => {
    const { matchingOptIn } = z.object({ matchingOptIn: z.boolean() }).strict().parse(req.body);
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub }, select: { role: true, birthYear: true, matchingOptIn: true, matchingConsentAt: true } });
    if (me.role !== "STUDENT") fail(403, "Only students can opt into matching");
    const age = me.birthYear ? minAgeFromBirthYear(me.birthYear) : 0;
    if (matchingOptIn && age < MATCHING_MIN_AGE) fail(400, `Matching is available from ${MATCHING_MIN_AGE} years of age.`);
    const matching = matchingOptIn;
    const user = await prisma.user.update({
      where: { id: req.user.sub },
      data: {
        matchingOptIn: matching,
        matchingConsentAt: matching ? (me.matchingOptIn ? me.matchingConsentAt : new Date()) : null,
      },
    });
    return { user };
  });

  /** Onboarding wizard: basics, interests, languages, consents. Stores birth year, never a date of birth. */
  app.post("/api/users/me/onboarding", async (req) => {
    const data = onboardingSchema.parse(req.body);
    const age = minAgeFromBirthYear(data.birthYear);
    if (data.birthYear > new Date().getFullYear() || age < MIN_AGE) fail(400, `You must be at least ${MIN_AGE} years old.`);
    // Under 18 matching is forced off, whatever the client sends.
    const matching = age >= MATCHING_MIN_AGE && data.matchingOptIn;
    const now = new Date();
    const current = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub }, select: { matchingOptIn: true, matchingConsentAt: true, termsAcceptedAt: true, onboardedAt: true } });
    // Consent timestamps are kept as first given; the matching timestamp moves only when the choice changes.
    const matchingConsentAt = matching === current.matchingOptIn ? current.matchingConsentAt : matching ? now : null;
    const user = await prisma.user.update({
      where: { id: req.user.sub },
      data: {
        birthYear: data.birthYear,
        program: data.program,
        interests: [...new Set(data.interests)],
        languages: data.languages,
        matchingOptIn: matching,
        matchingConsentAt,
        termsAcceptedAt: current.termsAcceptedAt ?? now,
        onboardedAt: current.onboardedAt ?? now,
      },
    });
    return { user };
  });
}
