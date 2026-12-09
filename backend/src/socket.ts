import type { FastifyInstance } from "fastify";
import type { Server } from "socket.io";
import { z } from "zod";
import { COOKIE_NAME, isSessionEnded, type SessionUser } from "./auth.js";
import { prisma } from "./db.js";
import { sendMessage } from "./messages.js";

const isMember = async (roomId: string, userId: string) =>
  (await prisma.chatMember.count({ where: { roomId, userId } })) > 0;

const sendBody = z.object({ roomId: z.string(), body: z.string().trim().min(1).max(2000) });
type Ack = (res: { ok: boolean; error?: string }) => void;

export function setupSocket(app: FastifyInstance, io: Server) {
  // Handshake auth: same HttpOnly JWT cookie as the REST API.
  io.use(async (socket, next) => {
    try {
      const token = app.parseCookie(socket.handshake.headers.cookie ?? "")[COOKIE_NAME];
      const user = app.jwt.verify<SessionUser>(token ?? "");
      if (await isSessionEnded(user)) throw new Error("revoked");
      socket.data.user = user;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", async (socket) => {
    const userId = (socket.data.user as SessionUser).sub;
    socket.join(`user:${userId}`);
    // Lets logout and account deletion disconnect this exact connection right away.
    socket.join(`session:${(socket.data.user as SessionUser).jti}`);
    const memberships = await prisma.chatMember.findMany({ where: { userId }, select: { roomId: true } });
    socket.join(memberships.map((m) => `room:${m.roomId}`));

    // Called by the client after joining, creating or being invited to a room.
    socket.on("room:join", async (roomId: unknown, ack?: Ack) => {
      if (typeof roomId === "string" && (await isMember(roomId, userId))) {
        socket.join(`room:${roomId}`);
        return ack?.({ ok: true });
      }
      ack?.({ ok: false, error: "Chat not found" });
    });

    socket.on("message:send", async (payload: unknown, ack?: Ack) => {
      const parsed = sendBody.safeParse(payload);
      if (!parsed.success) return ack?.({ ok: false, error: "Invalid message" });
      const { roomId, body } = parsed.data;
      // Membership, blocks, age, professor policy and rate limits are all checked in sendMessage, never trusted from the client.
      const result = await sendMessage(io, roomId, userId, body);
      // Only a verified member is let into the room's broadcast (the sender may not have joined yet, e.g. after an invite).
      if (result.ok) socket.join(`room:${roomId}`);
      ack?.(result.ok ? { ok: true } : { ok: false, error: result.error });
    });
  });
}
