import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { endAllSessions } from "../core/auth.js";
import { identityHash } from "./auth.js";
import { prisma, redis } from "../core/db.js";
import { fail } from "../core/http.js";
import { clearCheckin, clearPresence, clearProfessor } from "../domain/presence.js";

export const DELETED_NAME = "Gelöschtes Konto";

/**
 * Deletes the caller's account (Art. 17 GDPR). Personal data goes at once: name, university ID, study data, interests,
 * languages, matching, chats, messages, timetable, attendance, blocks and presence. The row stays with a neutral
 * name, so events and reports the person created keep valid references. The old university ID is replaced, so the
 * account can't be signed in to again. Events the person created stay, shown under the neutral name.
 */
export async function accountRoutes(app: FastifyInstance) {
  app.delete("/api/users/me", async (req) => {
    const body = z.object({ confirm: z.literal("DELETE") }).strict().safeParse(req.body);
    if (!body.success) fail(400, 'Confirm the deletion by sending {"confirm":"DELETE"}.');
    const me = req.user.sub;
    // First: if this step fails, the request fails and nothing is deleted. Once it succeeds, no old session survives,
    // even if a later step fails. Every session of this person ends, on every device.
    await endAllSessions(me);
    app.io.in(`user:${me}`).disconnectSockets(true);

    const current = await prisma.user.findUniqueOrThrow({ where: { id: me }, select: { uniId: true } });
    await prisma.$transaction([
      prisma.deletedIdentity.upsert({ where: { idHash: identityHash(current.uniId) }, update: {}, create: { idHash: identityHash(current.uniId) } }),
      prisma.message.deleteMany({ where: { senderId: me } }),
      prisma.chatMember.deleteMany({ where: { userId: me } }),
      prisma.block.deleteMany({ where: { OR: [{ blockerId: me }, { blockedId: me }] } }),
      prisma.eventAttendee.deleteMany({ where: { userId: me } }),
      prisma.eventReport.deleteMany({ where: { reporterId: me } }),
      prisma.scheduleEntry.deleteMany({ where: { userId: me } }),
      prisma.matchSuggestion.deleteMany({ where: { OR: [{ ownerId: me }, { otherId: me }] } }),
      prisma.user.update({
        where: { id: me },
        data: {
          fullName: DELETED_NAME,
          uniId: `deleted-${me}`,
          faculty: null,
          program: null,
          birthYear: null,
          languages: [],
          interests: [],
          matchingOptIn: false,
          matchingConsentAt: null,
          dmPolicy: "ALL",
          deletedAt: new Date(),
        },
      }),
    ]);

    // Live state: presence, check-in, professor status, and this session.
    await clearCheckin(redis, me);
    await clearPresence(redis, me);
    await clearProfessor(redis, me);
    return { ok: true };
  });
}
