import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma, redis } from "../db.js";
import { fail } from "../http.js";
import {
  clearPresence,
  clearProfessor,
  myProfessorStatus,
  PROF_STATUSES,
  PROF_TTL_MAX,
  PROF_TTL_MIN,
  PROF_VISIBILITY,
  recordHeartbeat,
  recordProfessor,
} from "../presence.js";

// .strict(): reject any payload that carries more than the building id (e.g. coordinates).
const heartbeatBody = z.object({ buildingId: z.string().min(1) }).strict();

// Invisible format characters (zero-width etc.) are stripped, so a note can't be "empty" while looking filled.
const locationNote = z
  .string()
  .max(60)
  .transform((s) => s.replace(/\p{Cf}/gu, "").trim())
  // No markup in a note: it is shown as plain text, and angle brackets are the way markup gets in.
  .refine((s) => !/[<>]/.test(s), "Angle brackets are not allowed in the note.")
  .transform((s) => (s === "" ? null : s))
  .nullable()
  .optional();

const professorBody = z
  .object({
    buildingId: z.string().min(1),
    status: z.enum(PROF_STATUSES),
    visibility: z.enum(PROF_VISIBILITY),
    ttlMinutes: z.number().int().min(PROF_TTL_MIN).max(PROF_TTL_MAX),
    locationNote,
  })
  .strict();

export async function presenceRoutes(app: FastifyInstance) {
  app.post("/api/presence/heartbeat", async (req) => {
    if (req.user.role !== "STUDENT") fail(403, "Only students share presence");
    const { buildingId } = heartbeatBody.parse(req.body);
    if (!(await prisma.building.findUnique({ where: { id: buildingId } }))) fail(400, "Unknown building");
    await recordHeartbeat(redis, req.user.sub, buildingId);
    return { ok: true };
  });

  /** Professors publish a status by hand. It expires after ttlMinutes; publish again to extend. */
  app.post("/api/presence/professor", async (req) => {
    if (req.user.role !== "PROFESSOR") fail(403, "Only professors publish a status");
    const { buildingId, status, visibility, ttlMinutes, locationNote: note } = professorBody.parse(req.body);
    if (!(await prisma.building.findUnique({ where: { id: buildingId } }))) fail(400, "Unknown building");
    const record = await recordProfessor(redis, req.user.sub, { buildingId, status, visibility, locationNote: note ?? null }, ttlMinutes);
    return { ok: true, status: record };
  });

  /** The professor's own published status, or null when hidden or expired. */
  app.get("/api/presence/professor/me", async (req) => {
    if (req.user.role !== "PROFESSOR") fail(403, "Only professors publish a status");
    return { status: await myProfessorStatus(redis, req.user.sub) };
  });

  /** Opt-out: removes the user from presence immediately instead of waiting for the TTL. */
  app.delete("/api/presence", async (req) => {
    await clearPresence(redis, req.user.sub);
    await clearProfessor(redis, req.user.sub);
    return { ok: true };
  });
}
