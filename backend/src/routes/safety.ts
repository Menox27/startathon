import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../core/db.js";
import { fail } from "../core/http.js";
import { deleteOwnMessage } from "../domain/messages.js";

const REPORT_REASONS = ["HARASSMENT", "SPAM", "SEXUAL", "THREAT", "OTHER"] as const;
const idParam = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) });

/** Block, report, delete own message, professor DM policy. Staff see reports only, never other chats. */
export async function safetyRoutes(app: FastifyInstance) {
  app.post("/api/blocks", async (req) => {
    const { userId } = z.object({ userId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).strict().parse(req.body);
    if (userId === req.user.sub) fail(400, "You can't block yourself.");
    if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) fail(404, "User not found");
    await prisma.block.upsert({
      where: { blockerId_blockedId: { blockerId: req.user.sub, blockedId: userId } },
      update: {},
      create: { blockerId: req.user.sub, blockedId: userId },
    });
    return { ok: true };
  });

  app.delete("/api/blocks/:id", async (req) => {
    const { id } = idParam.parse(req.params);
    await prisma.block.deleteMany({ where: { blockerId: req.user.sub, blockedId: id } });
    return { ok: true };
  });

  /** Only the people this user blocked (not the people who blocked them). */
  app.get("/api/blocks", async (req) => {
    const rows = await prisma.block.findMany({
      where: { blockerId: req.user.sub },
      orderBy: { createdAt: "desc" },
      select: { blocked: { select: { id: true, fullName: true } } },
    });
    return { blocks: rows.map((r) => r.blocked) };
  });

  /** Report a message you received. The report keeps a copy of the text, so the original can be deleted afterwards. */
  app.post("/api/reports", async (req, reply) => {
    const body = z
      .object({
        messageId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
        reason: z.enum(REPORT_REASONS),
        note: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(req.body);
    const message = await prisma.message.findUnique({ where: { id: body.messageId }, select: { id: true, body: true, roomId: true, senderId: true } });
    // Members only: a message you can't see can't be reported either (same answer as "not found").
    const member = message && (await prisma.chatMember.findUnique({ where: { roomId_userId: { roomId: message.roomId, userId: req.user.sub } }, select: { roomId: true } }));
    if (!message || !member) fail(404, "Message not found");
    if (message.senderId === req.user.sub) fail(400, "You can't report your own message.");
    const report = await prisma.report.create({
      data: {
        reporterId: req.user.sub,
        reportedId: message.senderId,
        messageId: message.id,
        roomId: message.roomId,
        bodySnapshot: message.body,
        reason: body.reason,
        note: body.note || null,
      },
      select: { id: true },
    });
    return reply.code(201).send({ id: report.id });
  });

  /** Staff (office) work through open reports. They see the reported text and nothing else of the chat. */
  app.get("/api/reports", async (req) => {
    if (req.user.role !== "OFFICE") fail(403, "Only the university office sees reports");
    const reports = await prisma.report.findMany({
      where: { status: "OPEN" },
      orderBy: { createdAt: "asc" },
      take: 100,
      select: {
        id: true,
        reason: true,
        note: true,
        bodySnapshot: true,
        createdAt: true,
        reporter: { select: { fullName: true } },
        reported: { select: { id: true, fullName: true } },
      },
    });
    return { reports };
  });

  app.patch("/api/reports/:id", async (req) => {
    if (req.user.role !== "OFFICE") fail(403, "Only the university office sees reports");
    const { id } = idParam.parse(req.params);
    const { status } = z.object({ status: z.literal("CLOSED") }).strict().parse(req.body);
    const updated = await prisma.report.updateMany({ where: { id, status: "OPEN" }, data: { status } });
    if (updated.count === 0) fail(404, "No such open report");
    return { ok: true };
  });

  /** Only the sender can delete a message. The room's other members see it disappear at once. */
  app.delete("/api/messages/:id", async (req) => {
    const { id } = idParam.parse(req.params);
    if (!(await deleteOwnMessage(app.io, id, req.user.sub))) fail(404, "Message not found");
    return { ok: true };
  });

  /** Professors: who may message you. OFF = nobody, OPEN_ONLY = only while your status is green. */
  app.patch("/api/users/me/dm-policy", async (req) => {
    if (req.user.role !== "PROFESSOR") fail(403, "Only professors set a message policy");
    const { dmPolicy } = z.object({ dmPolicy: z.enum(["ALL", "OPEN_ONLY", "OFF"]) }).strict().parse(req.body);
    const user = await prisma.user.update({ where: { id: req.user.sub }, data: { dmPolicy } });
    return { user };
  });
}
