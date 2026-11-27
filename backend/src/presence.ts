import type { Redis } from "ioredis";

export const PRESENCE_TTL_SECONDS = 120;
export const K_ANONYMITY = 3;

const buildingKey = (buildingId: string) => `presence:building:${buildingId}`;
const userKey = (userId: string) => `presence:user:${userId}`;

/** Counts below the k-anonymity threshold are never exposed. */
export const anonymize = (count: number) => (count >= K_ANONYMITY ? count : null);

/** Records that a user is in a building. Only the building id is stored, never coordinates. */
export async function recordHeartbeat(redis: Redis, userId: string, buildingId: string) {
  const previous = await redis.get(userKey(userId));
  const tx = redis.multi();
  if (previous && previous !== buildingId) tx.zrem(buildingKey(previous), userId);
  tx.zadd(buildingKey(buildingId), Date.now(), userId);
  tx.expire(buildingKey(buildingId), PRESENCE_TTL_SECONDS);
  tx.set(userKey(userId), buildingId, "EX", PRESENCE_TTL_SECONDS);
  await tx.exec();
}

export async function clearPresence(redis: Redis, userId: string) {
  const previous = await redis.get(userKey(userId));
  const tx = redis.multi();
  if (previous) tx.zrem(buildingKey(previous), userId);
  tx.del(userKey(userId));
  await tx.exec();
}

/** Who is in each building right now (user ids, after dropping heartbeats older than the TTL). Never leaves the server. */
export async function presentUsers(redis: Redis, buildingIds: string[]) {
  const cutoff = Date.now() - PRESENCE_TTL_SECONDS * 1000;
  const pipe = redis.pipeline();
  for (const id of buildingIds) {
    pipe.zremrangebyscore(buildingKey(id), "-inf", cutoff);
    pipe.zrange(buildingKey(id), 0, -1);
  }
  const results = (await pipe.exec()) ?? [];
  return Object.fromEntries(buildingIds.map((id, i) => [id, (results[i * 2 + 1]?.[1] as string[] | undefined) ?? []])) as Record<string, string[]>;
}

export type Match = { kind: "FACULTY" | "INTEREST"; key: string; count: number };
type Profile = { faculty: string | null; interests: string[] };

/**
 * What a viewer may see about a building: only how many others share their faculty or one of their interests,
 * each count shown from K_ANONYMITY people up. No total head count. `extra` adds demo people per key.
 */
export function matchesFor(viewer: Profile, others: Profile[], extra: (key: string, kind: Match["kind"]) => number = () => 0): Match[] {
  const keys = [
    ...(viewer.faculty ? [{ kind: "FACULTY" as const, key: viewer.faculty }] : []),
    ...viewer.interests.map((key) => ({ kind: "INTEREST" as const, key })),
  ];
  return keys.flatMap(({ kind, key }) => {
    const real = others.filter((o) => (kind === "FACULTY" ? o.faculty === key : o.interests.includes(key))).length;
    const count = anonymize(real + extra(key, kind));
    return count == null ? [] : [{ kind, key, count }];
  });
}

/**
 * Professors opt in to being shown by name, with their building and a status. Unlike student presence this is not
 * anonymous, so it is kept apart: one key per professor (expires like a heartbeat) plus an index set.
 */
export const PROF_STATUSES = ["BUSY", "MESSAGE", "OPEN"] as const; // red: do not disturb, yellow: write me, green: come sit with me
export type ProfStatus = (typeof PROF_STATUSES)[number];
const PROFS = "profs";
const profKey = (userId: string) => `prof:${userId}`;

export async function recordProfessor(redis: Redis, userId: string, buildingId: string, status: ProfStatus, ttl = PRESENCE_TTL_SECONDS) {
  await redis.multi().set(profKey(userId), JSON.stringify({ buildingId, status }), "EX", ttl).sadd(PROFS, userId).exec();
}

export async function clearProfessor(redis: Redis, userId: string) {
  await redis.multi().del(profKey(userId)).srem(PROFS, userId).exec();
}

/** Visible professors: userId -> { buildingId, status }. Prunes index entries whose key has expired. */
export async function visibleProfessors(redis: Redis) {
  const ids = await redis.smembers(PROFS);
  if (ids.length === 0) return {};
  const values = await redis.mget(ids.map(profKey));
  const expired = ids.filter((_, i) => !values[i]);
  if (expired.length) await redis.srem(PROFS, ...expired);
  return Object.fromEntries(
    ids.flatMap((id, i) => (values[i] ? [[id, JSON.parse(values[i]!) as { buildingId: string; status: ProfStatus }]] : [])),
  ) as Record<string, { buildingId: string; status: ProfStatus }>;
}

/** Pitch demo head count: 50–100 per building, stable per building and drifting slowly (new value every 5 min). */
export function demoCrowd(buildingId: string, now = Date.now()) {
  const seed = [...buildingId].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 1000;
  const drift = Math.sin(Math.floor(now / 300_000) / 3 + seed);
  return 50 + Math.round(((seed % 37) / 36) * 35 + (drift + 1) * 7.5);
}

/** Pitch demo: how many of the demo crowd share a faculty (15–45 %) or an interest (5–25 %). */
export function demoShare(buildingId: string, key: string, kind: Match["kind"], now = Date.now()) {
  const h = [...(buildingId + key)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 11) / 9973;
  const [lo, hi] = kind === "FACULTY" ? [0.15, 0.45] : [0.05, 0.25];
  return Math.round(demoCrowd(buildingId, now) * (lo + h * (hi - lo)));
}
