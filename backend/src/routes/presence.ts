import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma, redis } from "../db.js";
import { fail } from "../http.js";
import { clearPresence, clearProfessor, PROF_STATUSES, recordHeartbeat, recordProfessor } from "../presence.js";

// .strict(): reject any payload that carries more than the building id (e.g. coordinates).
const heartbeatBody = z.object({ buildingId: z.string().min(1) }).strict();
const professorBody = z.object({ buildingId: z.string().min(1), status: z.enum(PROF_STATUSES) }).strict();

export async function presenceRoutes(app: FastifyInstance) {
  app.post("/api/presence/heartbeat", async (req) => {
    if (req.user.role !== "STUDENT") fail(403, "Only students share presence");
    const { buildingId } = heartbeatBody.parse(req.body);
    if (!(await prisma.building.findUnique({ where: { id: buildingId } }))) fail(400, "Unknown building");
    await recordHeartbeat(redis, req.user.sub, buildingId);
    return { ok: true };
  });

  /** Professors: shown by name with building and status while they keep sending this. */
  app.post("/api/presence/professor", async (req) => {
    if (req.user.role !== "PROFESSOR") fail(403, "Only professors share a named status");
    const { buildingId, status } = professorBody.parse(req.body);
    if (!(await prisma.building.findUnique({ where: { id: buildingId } }))) fail(400, "Unknown building");
    await recordProfessor(redis, req.user.sub, buildingId, status);
    return { ok: true };
  });

  /** Opt-out: removes the user from presence immediately instead of waiting for the TTL. */
  app.delete("/api/presence", async (req) => {
    await clearPresence(redis, req.user.sub);
    await clearProfessor(redis, req.user.sub);
    return { ok: true };
  });
}
