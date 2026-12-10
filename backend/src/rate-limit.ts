import type { Redis } from "ioredis";

/** Fixed-window counter in Redis. Returns true while the caller is still within `limit` hits per `windowSeconds`. */
export async function withinLimit(redis: Redis, key: string, limit: number, windowSeconds: number) {
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, windowSeconds);
  return count <= limit;
}

export const MESSAGE_LIMIT = { limit: 20, windowSeconds: 60 }; // messages per user
export const NEW_DM_LIMIT = { limit: 10, windowSeconds: 3600 }; // new direct chats per user
