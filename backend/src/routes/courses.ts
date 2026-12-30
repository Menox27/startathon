import type { FastifyInstance } from "fastify";
import { prisma } from "../core/db.js";

/** The weekly timetable: students get their faculty's courses, professors the ones they teach, everyone else none. */
export async function courseRoutes(app: FastifyInstance) {
  app.get("/api/courses", async (req) => {
    const { sub, role } = req.user;
    const me = await prisma.user.findUniqueOrThrow({ where: { id: sub }, select: { faculty: true } });
    const where = role === "STUDENT" && me.faculty ? { faculty: me.faculty } : role === "PROFESSOR" ? { lecturerId: sub } : null;
    if (!where) return { courses: [] };
    const courses = await prisma.course.findMany({
      where,
      orderBy: [{ weekday: "asc" }, { start: "asc" }],
      select: { id: true, title: true, weekday: true, start: true, end: true, room: true, buildingId: true, lecturer: { select: { id: true, fullName: true, role: true } } },
    });
    return { courses };
  });
}
