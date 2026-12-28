import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import Fastify from "fastify";
import { Server } from "socket.io";
import { ZodError } from "zod";
import { authenticate, COOKIE_NAME } from "./auth.js";
import { prisma, redis } from "./db.js";
import { env } from "./env.js";
import { authRoutes } from "../routes/auth.js";
import { buildingRoutes } from "../routes/buildings.js";
import { chatRoutes } from "../routes/chats.js";
import { courseRoutes } from "../routes/courses.js";
import { eventRoutes } from "../routes/events.js";
import { matchRoutes } from "../routes/matches.js";
import { safetyRoutes } from "../routes/safety.js";
import { scheduleRoutes } from "../routes/schedule.js";
import { accountRoutes } from "../routes/account.js";
import { themeRoutes } from "../routes/theme.js";
import { presenceRoutes } from "../routes/presence.js";
import { userRoutes } from "../routes/users.js";
import { setupSocket } from "./socket.js";

declare module "fastify" {
  interface FastifyInstance {
    io: Server;
  }
}

export async function buildApp() {
  const origins = [env.FRONTEND_ORIGIN, env.MOBILE_ORIGIN].filter(Boolean);

  const app = Fastify({ logger: env.NODE_ENV !== "test" });

  await app.register(cors, {
    origin: origins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  });
  await app.register(cookie);
  await app.register(jwt, { secret: env.JWT_SECRET, cookie: { cookieName: COOKIE_NAME, signed: false } });

  const io = new Server(app.server, { cors: { origin: origins, credentials: true } });
  app.decorate("io", io);
  setupSocket(app, io);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "Validation failed", issues: err.issues });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    // Some errors carry a structured report (e.g. the timetable health check): pass it on.
    const details = (err as { details?: unknown }).details;
    if (status < 500) return reply.code(status).send({ error: (err as Error).message, ...(details ? { details } : {}) });
    req.log.error(err);
    return reply.code(500).send({ error: "Internal Server Error" });
  });

  app.get("/health", async () => ({ ok: true }));
  await app.register(themeRoutes);
  await app.register(authRoutes);
  await app.register(async (secured) => {
    secured.addHook("onRequest", authenticate);
    await secured.register(buildingRoutes);
    await secured.register(presenceRoutes);
    await secured.register(eventRoutes);
    await secured.register(courseRoutes);
    await secured.register(chatRoutes);
    await secured.register(userRoutes);
    await secured.register(matchRoutes);
    await secured.register(safetyRoutes);
    await secured.register(scheduleRoutes);
    await secured.register(accountRoutes);
  });

  app.addHook("preClose", async () => {
    io.disconnectSockets(true);
  });
  app.addHook("onClose", async () => {
    await Promise.all([prisma.$disconnect(), redis.quit()]);
  });

  return app;
}
