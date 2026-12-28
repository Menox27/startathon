import type { Prisma } from "@prisma/client";
import { addDays, endOfDay, parseISO, startOfDay } from "date-fns";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../core/db.js";
import { fail } from "../core/http.js";
import { INTERESTS } from "../core/personas.js";

export const eventSelect = {
  id: true,
  title: true,
  description: true,
  buildingId: true,
  startTime: true,
  endTime: true,
  status: true,
  rejectionReason: true,
  rejectionNote: true,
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

/** Office decisions. A rejection must say why; the note is required for OTHER so the statement of reasons is never empty. */
const REJECT_REASONS = ["INAPPROPRIATE", "MISLEADING", "SPAM", "NOT_UNIVERSITY", "DUPLICATE", "OTHER"] as const;
const REPORT_REASONS = ["MISLEADING", "SPAM", "INAPPROPRIATE", "UNSAFE", "OTHER"] as const;
const noteText = z.string().trim().max(500).optional().transform((v) => (v ? v : undefined));
const statusBody = z.discriminatedUnion("status", [
  z.object({ status: z.literal("APPROVED") }).strict(),
  z
    .object({ status: z.literal("REJECTED"), reason: z.enum(REJECT_REASONS), note: noteText })
    .strict()
    .refine((b) => b.reason !== "OTHER" || !!b.note, { message: "Please explain the reason.", path: ["note"] }),
]);
const idParam = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) });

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
    const { id } = idParam.parse(req.params);
    const body = statusBody.parse(req.body);
    if (!(await prisma.event.findUnique({ where: { id } }))) fail(404, "Event not found");
    const data =
      body.status === "APPROVED"
        ? { status: "APPROVED" as const, rejectionReason: null, rejectionNote: null }
        : { status: "REJECTED" as const, rejectionReason: body.reason, rejectionNote: body.note ?? null };
    const event = await prisma.event.update({ where: { id }, data, select: eventSelect });
    return { event };
  });

  /** Any signed-in user can flag an approved event they can see. One report per user and event. */
  app.post("/api/events/:id/reports", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z
      .object({ reason: z.enum(REPORT_REASONS), note: noteText })
      .strict()
      .refine((b) => b.reason !== "OTHER" || !!b.note, { message: "Please describe the problem.", path: ["note"] })
      .parse(req.body);
    const event = await prisma.event.findUnique({ where: { id }, select: { status: true, createdById: true } });
    if (!event || event.status !== "APPROVED") fail(404, "Event not found");
    if (event.createdById === req.user.sub) fail(400, "You can't report your own event.");
    try {
      const report = await prisma.eventReport.create({
        data: { eventId: id, reporterId: req.user.sub, reason: body.reason, note: body.note ?? null },
        select: { id: true },
      });
      return reply.code(201).send({ id: report.id });
    } catch (err) {
      if ((err as { code?: string }).code === "P2002") fail(409, "You have already reported this event.");
      throw err;
    }
  });

  /** The reporter's own reports and what the office decided (the reporter never learns who decided). */
  app.get("/api/event-reports/mine", async (req) => {
    const reports = await prisma.eventReport.findMany({
      where: { reporterId: req.user.sub },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, outcome: true, reason: true, createdAt: true, event: { select: { id: true, title: true } } },
    });
    return { reports };
  });

  /** Office queue of open reports, oldest first. */
  app.get("/api/event-reports", async (req) => {
    if (req.user.role !== "OFFICE") fail(403, "Only the university office sees event reports");
    const reports = await prisma.eventReport.findMany({
      where: { status: "OPEN" },
      orderBy: { createdAt: "asc" },
      take: 100,
      select: {
        id: true,
        reason: true,
        note: true,
        createdAt: true,
        event: { select: { id: true, title: true, status: true, createdBy: { select: { fullName: true } } } },
      },
    });
    return { reports };
  });

  /**
   * Office decision on one report. DISMISS closes only this report. REMOVE rejects the event with a reason
   * and closes every open report on it, so the event is not reviewed twice.
   */
  app.patch("/api/event-reports/:id", async (req) => {
    if (req.user.role !== "OFFICE") fail(403, "Only the university office sees event reports");
    const { id } = idParam.parse(req.params);
    const body = z
      .discriminatedUnion("action", [
        z.object({ action: z.literal("DISMISS") }).strict(),
        z
          .object({ action: z.literal("REMOVE"), reason: z.enum(REJECT_REASONS), note: noteText })
          .strict()
          .refine((b) => b.reason !== "OTHER" || !!b.note, { message: "Please explain the reason.", path: ["note"] }),
      ])
      .parse(req.body);
    const report = await prisma.eventReport.findFirst({ where: { id, status: "OPEN" }, select: { id: true, eventId: true } });
    if (!report) fail(404, "No such open report");
    if (body.action === "DISMISS") {
      await prisma.eventReport.update({ where: { id: report.id }, data: { status: "CLOSED", outcome: "DISMISSED" } });
      return { ok: true };
    }
    await prisma.$transaction([
      prisma.event.update({
        where: { id: report.eventId },
        data: { status: "REJECTED", rejectionReason: body.reason, rejectionNote: body.note ?? null },
      }),
      prisma.eventReport.updateMany({
        where: { eventId: report.eventId, status: "OPEN" },
        data: { status: "CLOSED", outcome: "REMOVED" },
      }),
    ]);
    return { ok: true };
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
