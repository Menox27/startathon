import { prisma, redis } from "../core/db.js";
import { minAgeFromBirthYear } from "./matching.js";
import { myProfessorStatus } from "./presence.js";

/** Users who block or are blocked by `userId`, in either direction. */
export async function blockedIdsFor(userId: string): Promise<string[]> {
  const rows = await prisma.block.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  });
  return [...new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)))];
}

/** Why `senderId` may not write to `recipientId` right now, or null when they may. The single place for DM rules. */
export async function directMessageBlockReason(senderId: string, recipientId: string): Promise<string | null> {
  if (senderId === recipientId) return "You can't message yourself.";
  const [sender, recipient] = await Promise.all([
    prisma.user.findUnique({ where: { id: senderId }, select: { role: true, birthYear: true } }),
    prisma.user.findUnique({ where: { id: recipientId }, select: { role: true, birthYear: true, dmPolicy: true } }),
  ]);
  if (!sender || !recipient) return "Recipient not found.";
  if (!["STUDENT", "PROFESSOR"].includes(sender.role) || !["STUDENT", "PROFESSOR"].includes(recipient.role)) {
    return "Direct messages are only between students and professors.";
  }
  if ((await blockedIdsFor(senderId)).includes(recipientId)) return "You can't message this person.";

  // Under 18: no direct messages at all (concept: DMs with strangers from 18). Unknown age counts as under 18.
  for (const u of [sender, recipient]) {
    if (u.role === "STUDENT" && (u.birthYear == null || minAgeFromBirthYear(u.birthYear) < 18)) {
      return "Direct messages are available from 18 years of age.";
    }
  }

  // Professors decide who may write to them: nobody, or only while showing green.
  if (recipient.role === "PROFESSOR") {
    if (recipient.dmPolicy === "OFF") return "This professor doesn't accept direct messages.";
    if (recipient.dmPolicy === "OPEN_ONLY") {
      const status = await myProfessorStatus(redis, recipientId);
      if (status?.status !== "OPEN") return "This professor only accepts messages while showing green.";
    }
  }
  return null;
}
