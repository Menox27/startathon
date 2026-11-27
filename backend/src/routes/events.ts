import type { Prisma } from "@prisma/client";
import { addDays, endOfDay, parseISO, startOfDay } from "date-fns";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { fail } from "../http.js";
import { INTERESTS } from "../personas.js";

export const eventSelect = {
  id: true,
  title: true,
  description: true,
  buildingId: true,
  startTime: true,
  endTime: true,
  status: true,
  category: true,
  tags: true,
  faculty: true,
  group: { select: { id: true, name: true } },
  createdBy: { select: { id: true, fullName: true, role: true } },
  attendees: { orderBy: { createdAt: "asc" }, select: { user: { select: { id: true, fullName: true, role: true } } } },
} satisfies Prisma.EventSelect;

const createEventBody = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).optional(),
    buildingId: z.string().min(1),
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
    category: z.enum(["STUDY", "LEISURE", "TRAINING", "CLUB", "CAREER"]),
    tags: z.array(z.enum(INTERESTS)).max(INTERESTS.length).default([]),
  })
  .refine((e) => e.endTime > e.startTime, { message: "endTime must be after startTime", path: ["endTime"] });

export async function eventRoutes(app: FastifyInstance) {
  app.get("/api/events", async (req) => {
    const { date } = z.object({ date: z.iso.date().optional() }).parse(req.query);
    const { sub, role } = req.user;
    const visible: Prisma.EventWhereInput[] = [{ status: "APPROVED" }, { createdById: sub }];
    if (role === "OFFICE") visible.push({ status: "PENDING" });
    const day = date ? parseISO(date) : null;
    const events = await prisma.event.findMany({
      where: {
        OR: visible,
        ...(day && { startTime: { lte: endOfDay(day) }, endTime: { gte: startOfDay(day) } }),
      },
      orderBy: { startTime: "asc" },
      select: eventSelect,
    });
    return { events };
  });

  app.post("/api/events", async (req, reply) => {
    const { sub, role } = req.user;
    if (role === "STUDENT") fail(403, "Students cannot create events");
    const body = createEventBody.parse(req.body);
    if (!(await prisma.building.findUnique({ where: { id: body.buildingId } }))) fail(400, "Unknown building");
    const me = await prisma.user.findUniqueOrThrow({ where: { id: sub }, select: { faculty: true } });
    // the organiser's own public channel becomes the event's group
    const group = await prisma.chatRoom.findFirst({ where: { type: "PUBLIC_CLUB", createdById: sub }, orderBy: { createdAt: "asc" } });
    const event = await prisma.event.create({
      data: {
        ...body,
        // Clubs need approval by the office; councils, professors and the office publish directly.
        status: role === "CLUB" ? "PENDING" : "APPROVED",
        faculty: me.faculty,
        groupId: group?.id,
        createdById: sub,
      },
      select: eventSelect,
    });
    return reply.code(201).send({ event });
  });

  app.patch("/api/events/:id/status", async (req) => {
    if (req.user.role !== "OFFICE") fail(403, "Only the university office can moderate events");
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { status } = z.object({ status: z.enum(["APPROVED", "REJECTED"]) }).parse(req.body);
    if (!(await prisma.event.findUnique({ where: { id } }))) fail(404, "Event not found");
    const event = await prisma.event.update({ where: { id }, data: { status }, select: eventSelect });
    return { event };
  });

  /**
   * Upcoming events for the current user, scored: events of groups they joined (+5), of their faculty (+3),
   * and +2 per matching interest. Only events with a positive score, best first.
   */
  app.get("/api/recommendations", async (req) => {
    const { sub } = req.user;
    const me = await prisma.user.findUniqueOrThrow({ where: { id: sub }, select: { faculty: true, interests: true } });
    const groups = new Set((await prisma.chatMember.findMany({ where: { userId: sub }, select: { roomId: true } })).map((m) => m.roomId));
    const now = new Date();
    const events = await prisma.event.findMany({
      where: { status: "APPROVED", createdById: { not: sub }, endTime: { gte: now }, startTime: { lte: addDays(now, 14) } },
      orderBy: { startTime: "asc" },
      select: eventSelect,
    });
    const recommendations = events
      .map((event) => {
        const group = !!event.group && groups.has(event.group.id);
        const faculty = !!me.faculty && event.faculty === me.faculty;
        const interests = event.tags.filter((t) => me.interests.includes(t));
        return { event, reasons: { group, faculty, interests }, score: (group ? 5 : 0) + (faculty ? 3 : 0) + interests.length * 2 };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score || a.event.startTime.getTime() - b.event.startTime.getTime())
      .slice(0, 12)
      .map(({ event, reasons }) => ({ event, reasons }));
    return { recommendations };
  });

  // Sign up / withdraw. Only approved events accept attendees.
  for (const method of ["POST", "DELETE"] as const) {
    app.route({
      method,
      url: "/api/events/:id/attend",
      handler: async (req) => {
        const { id } = z.object({ id: z.string() }).parse(req.params);
        const key = { eventId: id, userId: req.user.sub };
        const found = await prisma.event.findUnique({ where: { id }, select: { status: true } });
        if (found?.status !== "APPROVED") fail(404, "Event not found");
        if (method === "POST") {
          await prisma.eventAttendee.upsert({ where: { eventId_userId: key }, update: {}, create: key });
        } else {
          await prisma.eventAttendee.deleteMany({ where: key });
        }
        return { event: await prisma.event.findUnique({ where: { id }, select: eventSelect }) };
      },
    });
  }
}
