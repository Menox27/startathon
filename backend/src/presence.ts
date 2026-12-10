import type { Redis } from "ioredis";

export const PRESENCE_TTL_SECONDS = 120;
/** A check-in shows you on the map for at most this long. Heartbeats do not extend it; the student must check in again. */
export const CHECKIN_TTL_SECONDS = 2 * 60 * 60;
/** Counts below this are never exposed (k-anonymity). */
export const K_ANONYMITY = 5;
/** Shown counts are rounded to steps of this size, so exact head counts can't be read off the map. */
export const COUNT_STEP = 5;

const buildingKey = (buildingId: string) => `presence:building:${buildingId}`;
const userKey = (userId: string) => `presence:user:${userId}`;
const checkinKey = (userId: string) => `presence:checkin:${userId}`;

/** Below the threshold: null (hidden). Otherwise the count rounded to the nearest step. */
export const anonymize = (count: number) => (count >= K_ANONYMITY ? Math.round(count / COUNT_STEP) * COUNT_STEP : null);

/** Starts a check-in. The key expires on its own after CHECKIN_TTL_SECONDS. */
export async function startCheckin(redis: Redis, userId: string) {
  await redis.set(checkinKey(userId), "1", "EX", CHECKIN_TTL_SECONDS);
  return new Date(Date.now() + CHECKIN_TTL_SECONDS * 1000).toISOString();
}

export async function hasCheckin(redis: Redis, userId: string) {
  return (await redis.exists(checkinKey(userId))) === 1;
}

export async function clearCheckin(redis: Redis, userId: string) {
  await redis.del(checkinKey(userId));
}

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
 * Professors publish a status by hand: a status, a building, an optional short note, who may see it, and an expiry of
 * 30 min to 4 h. Stored only in Redis with that TTL, so nothing is kept after it runs out. No history, no automatic
 * re-sending, nothing is shown without an explicit publish (default: invisible).
 */
export const PROF_STATUSES = ["BUSY", "MESSAGE", "OPEN"] as const; // red: do not disturb, yellow: write me, green: come sit with me
export type ProfStatus = (typeof PROF_STATUSES)[number];
export const PROF_VISIBILITY = ["ALL", "PROFESSORS"] as const;
export type ProfVisibility = (typeof PROF_VISIBILITY)[number];
export const PROF_TTL_MIN = 30;
export const PROF_TTL_MAX = 240;

export type ProfRecord = {
  buildingId: string;
  status: ProfStatus;
  visibility: ProfVisibility;
  locationNote: string | null;
  expiresAt: string;
};
export type ProfPublish = Omit<ProfRecord, "expiresAt">;

const PROFS = "profs";
const profKey = (userId: string) => `prof:${userId}`;

export async function recordProfessor(redis: Redis, userId: string, publish: ProfPublish, ttlMinutes: number) {
  const ttlSeconds = ttlMinutes * 60;
  const record: ProfRecord = { ...publish, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() };
  await redis.multi().set(profKey(userId), JSON.stringify(record), "EX", ttlSeconds).sadd(PROFS, userId).exec();
  return record;
}

export async function clearProfessor(redis: Redis, userId: string) {
  await redis.multi().del(profKey(userId)).srem(PROFS, userId).exec();
}

/** The caller's own current status, or null when hidden or expired. */
export async function myProfessorStatus(redis: Redis, userId: string): Promise<ProfRecord | null> {
  const raw = await redis.get(profKey(userId));
  return raw ? (JSON.parse(raw) as ProfRecord) : null;
}

/** Currently published professor statuses: userId -> record. Prunes index entries whose key has expired. */
export async function visibleProfessors(redis: Redis) {
  const ids = await redis.smembers(PROFS);
  if (ids.length === 0) return {} as Record<string, ProfRecord>;
  const values = await redis.mget(ids.map(profKey));
  const expired = ids.filter((_, i) => !values[i]);
  if (expired.length) await redis.srem(PROFS, ...expired);
  return Object.fromEntries(
    ids.flatMap((id, i) => (values[i] ? [[id, JSON.parse(values[i]!) as ProfRecord]] : [])),
  ) as Record<string, ProfRecord>;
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
