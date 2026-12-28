import type { Server } from "socket.io";
import { prisma, redis } from "../core/db.js";
import { directMessageBlockReason } from "./dm-rules.js";
import { MESSAGE_LIMIT, withinLimit } from "../core/rate-limit.js";

export type SendResult = { ok: true; message: unknown } | { ok: false; error: string };

/** Sends a message after membership, block, age, professor policy and rate-limit checks. Used by sockets and tests. */
export async function sendMessage(io: Server, roomId: string, senderId: string, body: string): Promise<SendResult> {
  const member = await prisma.chatMember.findUnique({ where: { roomId_userId: { roomId, userId: senderId } }, select: { roomId: true } });
  if (!member) return { ok: false, error: "Chat not found" };
  if (!(await withinLimit(redis, `rl:msg:${senderId}`, MESSAGE_LIMIT.limit, MESSAGE_LIMIT.windowSeconds))) {
    return { ok: false, error: "Too many messages. Please wait a minute." };
  }
  const room = await prisma.chatRoom.findUnique({ where: { id: roomId }, select: { type: true, members: { select: { userId: true } } } });
  if (room?.type === "DIRECT") {
    const other = room.members.find((m) => m.userId !== senderId);
    const reason = other ? await directMessageBlockReason(senderId, other.userId) : "Chat not found";
    if (reason) return { ok: false, error: reason };
  }
  const message = await prisma.message.create({
    data: { roomId, senderId, body },
    include: { sender: { select: { id: true, fullName: true, role: true } } },
  });
  io.to(`room:${roomId}`).emit("message:new", message);
  return { ok: true, message };
}

/** Only the sender may delete a message. Everyone else gets "not found", as if it did not exist. */
export async function deleteOwnMessage(io: Server, messageId: string, userId: string): Promise<boolean> {
  const message = await prisma.message.findFirst({ where: { id: messageId, senderId: userId }, select: { id: true, roomId: true } });
  if (!message) return false;
  await prisma.message.delete({ where: { id: message.id } });
  io.to(`room:${message.roomId}`).emit("message:deleted", { id: message.id, roomId: message.roomId });
  return true;
}
