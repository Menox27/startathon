import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../core/db.js";
import { fail } from "../core/http.js";
import { blockedIdsFor } from "../domain/dm-rules.js";
import { ageFromBirthYear, minAgeFromBirthYear } from "../domain/matching.js";

const SPAN = 5;

/** Suggestions for the signed-in student. Served only while both sides still have matching opted in. */
export async function matchRoutes(app: FastifyInstance) {
  app.get("/api/matches", async (req) => {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub }, select: { role: true, matchingOptIn: true, birthYear: true } });
    if (me.role !== "STUDENT" || !me.matchingOptIn) return { matches: [] };
    const blocked = await blockedIdsFor(req.user.sub);
    const rows = await prisma.matchSuggestion.findMany({
      where: { ownerId: req.user.sub, dismissedAt: null, other: { matchingOptIn: true, role: "STUDENT", id: { notIn: blocked } } },
      orderBy: { score: "desc" },
      take: 20,
      select: { score: true, reason: true, other: { select: { id: true, fullName: true, program: true, birthYear: true } } },
    });
    const now = new Date();
    return {
      // Only what the viewer needs: name, programme, an age span (never the exact age) and the reason.
      matches: rows.map((r) => {
        // The birthday is unknown: the span must include the lowest and the highest age the birth year allows.
        const birthYear = r.other.birthYear ?? now.getFullYear();
        const low = Math.floor(minAgeFromBirthYear(birthYear, now) / SPAN) * SPAN;
        const high = Math.floor(ageFromBirthYear(birthYear, now) / SPAN) * SPAN + SPAN - 1;
        return {
          user: { id: r.other.id, fullName: r.other.fullName, program: r.other.program },
          ageRange: `${low}–${high}`,
          score: r.score,
          reason: r.reason,
        };
      }),
    };
  });

  /** Hide one suggestion. It stays hidden after the next batch run. */
  app.post("/api/matches/:otherId/dismiss", async (req) => {
    // Ids are cuid-like. Anything else is malformed (e.g. a NUL byte would reach the database and fail there).
    const { otherId } = z.object({ otherId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).parse(req.params);
    const updated = await prisma.matchSuggestion.updateMany({
      where: { ownerId: req.user.sub, otherId },
      data: { dismissedAt: new Date() },
    });
    if (updated.count === 0) fail(404, "No such suggestion");
    return { ok: true };
  });
}
