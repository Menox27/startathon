import { endOfDay, startOfDay } from "date-fns";
import type { FastifyInstance } from "fastify";
import { prisma, redis } from "../core/db.js";
import { env } from "../core/env.js";
import { demoShare, matchesFor, presentUsers, visibleProfessors } from "../domain/presence.js";
import { eventSelect } from "./events.js";

export async function buildingRoutes(app: FastifyInstance) {
  app.get("/api/buildings", async (req) => {
    const now = new Date();
    const buildings = await prisma.building.findMany({
      orderBy: { name: "asc" },
      include: {
        events: {
          // approved events that overlap today (server timezone)
          where: { status: "APPROVED", startTime: { lte: endOfDay(now) }, endTime: { gte: startOfDay(now) } },
          orderBy: { startTime: "asc" },
          select: eventSelect,
        },
      },
    });
    const present = await presentUsers(redis, buildings.map((b) => b.id));
    const viewer = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub }, select: { faculty: true, interests: true } });
    const otherIds = [...new Set(Object.values(present).flat())].filter((id) => id !== req.user.sub);
    const profiles = new Map(
      (await prisma.user.findMany({ where: { id: { in: otherIds } }, select: { id: true, faculty: true, interests: true } })).map((p) => [p.id, p]),
    );
    // "PROFESSORS" visibility: only other professors see the status.
    const profs = Object.fromEntries(
      Object.entries(await visibleProfessors(redis)).filter(([, p]) => p.visibility === "ALL" || req.user.role === "PROFESSOR"),
    );
    const users = await prisma.user.findMany({ where: { id: { in: Object.keys(profs) } }, select: { id: true, fullName: true, role: true } });
    const professors = users.map((user) => ({ user, ...profs[user.id] }));
    return {
      buildings: buildings.map((b) => ({
        ...b,
        // Demo mode adds simulated people; every such count is labelled, so nobody takes it for real data.
        matches: matchesFor(
          viewer,
          present[b.id].flatMap((id) => profiles.get(id) ?? []),
          env.DEMO_CROWD === "true" ? (key, kind) => demoShare(b.id, key, kind) : undefined,
        ).map((m) => ({ ...m, simulated: env.DEMO_CROWD === "true" })),
        professors: professors
          .filter((p) => p.buildingId === b.id)
          .map(({ user, status, locationNote, expiresAt }) => ({ user, status, locationNote, expiresAt })),
      })),
    };
  });
}
