import { addDays, subDays } from "date-fns";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../core/db.js";
import { fail } from "../core/http.js";
import { FUTURE_DAYS, MAX_ICS_CHARS, PAST_DAYS, parseIcs } from "../domain/ical.js";

const importBody = z.object({ ics: z.string().min(1).max(MAX_ICS_CHARS), dryRun: z.boolean().optional() }).strict();

/**
 * Student timetable import (iCalendar). Only the student sees their entries. Importing the same file again updates
 * entries by UID and removes lessons that disappeared from the file. `dryRun` runs the health check only.
 */
export async function scheduleRoutes(app: FastifyInstance) {
  app.get("/api/schedule", async (req) => {
    if (req.user.role !== "STUDENT") fail(403, "Only students have an imported timetable");
    const now = new Date();
    const entries = await prisma.scheduleEntry.findMany({
      where: { userId: req.user.sub, end: { gte: subDays(now, PAST_DAYS) }, start: { lte: addDays(now, FUTURE_DAYS) } },
      orderBy: { start: "asc" },
      select: { id: true, title: true, location: true, start: true, end: true },
    });
    return { entries };
  });

  app.post("/api/schedule/import", async (req) => {
    if (req.user.role !== "STUDENT") fail(403, "Only students import a timetable");
    const { ics, dryRun } = importBody.parse(req.body);
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub }, select: { program: true } });
    if (!me.program) fail(400, "Set your study programme first, then import the timetable.");

    const now = new Date();
    const report = parseIcs(ics, now);
    if (!report.ok) return reply422(report);
    // A file with no usable lessons (e.g. only lessons outside the date window) must not wipe the stored timetable.
    if (report.events.length === 0) fail(422, "This calendar has no lessons in the supported date range. Your current timetable was kept.");

    const existing = await prisma.scheduleEntry.findMany({ where: { userId: req.user.sub }, select: { uid: true } });
    const known = new Set(existing.map((e) => e.uid));
    // Only lessons that are no longer in the file are removed; skipped ones stay (they are still in the calendar).
    const present = new Set(report.presentUids);
    const created = report.events.filter((e) => !known.has(e.uid)).length;
    const updated = report.events.length - created;
    const removed = existing.filter((e) => !present.has(e.uid)).length;
    const summary = { ...report, presentUids: undefined, counts: { ...report.counts, created, updated, removed } };
    if (dryRun) return { dryRun: true, report: summary };

    await prisma.$transaction([
      ...report.events.map((e) =>
        prisma.scheduleEntry.upsert({
          where: { userId_uid: { userId: req.user.sub, uid: e.uid } },
          create: { userId: req.user.sub, uid: e.uid, title: e.title, location: e.location, start: e.start, end: e.end },
          update: { title: e.title, location: e.location, start: e.start, end: e.end },
        }),
      ),
      prisma.scheduleEntry.deleteMany({ where: { userId: req.user.sub, uid: { notIn: [...present] } } }),
    ]);
    return { dryRun: false, report: summary };
  });

  /** Removes every imported entry of the student. */
  app.delete("/api/schedule", async (req) => {
    if (req.user.role !== "STUDENT") fail(403, "Only students have an imported timetable");
    const { count } = await prisma.scheduleEntry.deleteMany({ where: { userId: req.user.sub } });
    return { ok: true, removed: count };
  });
}

function reply422(report: { errors: string[]; warnings: string[] }): never {
  throw Object.assign(new Error(report.errors.join(" ")), { statusCode: 422, details: report });
}
