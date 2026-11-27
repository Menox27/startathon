import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { INTERESTS } from "../personas.js";

/** Directory search for DMs and private-group invites. Needs a query, so it can't dump all users. */
export async function userRoutes(app: FastifyInstance) {
  app.get("/api/users", async (req) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(50) }).parse(req.query);
    const users = await prisma.user.findMany({
      where: { id: { not: req.user.sub }, fullName: { contains: q, mode: "insensitive" } },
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
}
