// Account deletion: personal data gone at once, old sessions and old university ID dead, references kept. Seeded database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { buildApp } from "../src/core/app.js";
import { COOKIE_NAME } from "../src/core/auth.js";
import { prisma, redis } from "../src/core/db.js";
import { env } from "../src/core/env.js";
import { DELETED_NAME } from "../src/routes/account.js";
import { identityHash } from "../src/routes/auth.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const stamp = Date.now();
let userId = "";
let uniId = "";
let cookie = "";

/** A throwaway student, so the demo personas stay untouched. Session signed directly with a known jti. */
async function makeStudent() {
  uniId = `t${stamp}`;
  const user = await prisma.user.create({
    data: { uniId, fullName: "Wegwerf Test", role: "STUDENT", faculty: "MECHANICAL", program: "Maschinenbau", birthYear: 2003, interests: ["MUSIC"], languages: [{ code: "de", level: "C1" }], matchingOptIn: true, termsAcceptedAt: new Date(), onboardedAt: new Date() },
  });
  userId = user.id;
  const jti = randomUUID();
  const token = app.jwt.sign({ sub: user.id, role: "STUDENT", jti });
  cookie = `${COOKIE_NAME}=${token}`;
  await redis.set(`presence:checkin:${userId}`, "1", "EX", 600);
  await redis.set(`presence:user:${userId}`, "hauptgebaeude", "EX", 600);
  return jti;
}
const as = (method: "GET" | "DELETE" | "POST", url: string, payload?: object) => app.inject({ method, url, payload, headers: { cookie } });

before(async () => {
  for (const p of ["student2", "club"]) {
    const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona: p } });
    assert.equal(res.statusCode, 200);
  }
});
after(async () => {
  await prisma.user.deleteMany({ where: { uniId: { startsWith: "deleted-" }, fullName: DELETED_NAME, createdAt: { gte: new Date(stamp - 1000) } } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { uniId: { startsWith: "t" + stamp } } });
  await app.close();
});

test("deleting needs an explicit confirmation", async () => {
  await makeStudent();
  assert.equal((await as("DELETE", "/api/users/me")).statusCode, 400);
  assert.equal((await as("DELETE", "/api/users/me", { confirm: "yes" })).statusCode, 400);
  assert.equal((await as("GET", "/api/auth/me")).statusCode, 200, "still signed in after a refused request");
});

test("the account is anonymised at once: name, university ID, study data, interests, matching and presence", async () => {
  const oldId = uniId;
  const res = await as("DELETE", "/api/users/me", { confirm: "DELETE" });
  assert.equal(res.statusCode, 200);
  const row = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assert.equal(row.fullName, DELETED_NAME);
  assert.notEqual(row.uniId, oldId);
  assert.ok(row.deletedAt);
  assert.equal(row.faculty, null);
  assert.equal(row.program, null);
  assert.equal(row.birthYear, null);
  assert.deepEqual(row.interests, []);
  assert.deepEqual(row.languages, []);
  assert.equal(row.matchingOptIn, false);
  assert.equal(await prisma.user.count({ where: { uniId: oldId } }), 0, "the old university ID can't be used anymore");
  assert.equal(await redis.exists(`presence:checkin:${userId}`), 0);
  assert.equal(await redis.exists(`presence:user:${userId}`), 0);
});

test("the old session stops working at once", async () => {
  assert.equal((await as("GET", "/api/auth/me")).statusCode, 401);
});

test("chats, messages, timetable, attendance and blocks of the person are removed", async () => {
  const jti = await makeStudent();
  void jti;
  const room = await prisma.chatRoom.create({ data: { type: "PRIVATE_GROUP", name: "Test", members: { create: [{ userId }] } } });
  await prisma.message.create({ data: { roomId: room.id, senderId: userId, body: "weg damit" } });
  await prisma.scheduleEntry.create({ data: { userId, uid: `del-${stamp}`, title: "x", start: new Date(), end: new Date(Date.now() + 3600e3) } });
  const other = await prisma.user.findFirstOrThrow({ where: { role: "STUDENT", NOT: { id: userId } } });
  await prisma.block.create({ data: { blockerId: userId, blockedId: other.id } });

  assert.equal((await as("DELETE", "/api/users/me", { confirm: "DELETE" })).statusCode, 200);
  assert.equal(await prisma.message.count({ where: { senderId: userId } }), 0);
  assert.equal(await prisma.chatMember.count({ where: { userId } }), 0);
  assert.equal(await prisma.scheduleEntry.count({ where: { userId } }), 0);
  assert.equal(await prisma.block.count({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } }), 0);
  await prisma.chatRoom.delete({ where: { id: room.id } }).catch(() => undefined);
});

test("events the person created stay, shown under the neutral name; references still resolve", async () => {
  const jti = await makeStudent();
  void jti;
  const club = await prisma.user.findFirstOrThrow({ where: { role: "CLUB", deletedAt: null } });
  const event = await prisma.event.create({
    data: { title: `keep-${stamp}`, buildingId: "mensa", startTime: new Date(), endTime: new Date(Date.now() + 3600e3), status: "APPROVED", category: "LEISURE", createdById: userId },
  });
  await as("DELETE", "/api/users/me", { confirm: "DELETE" });
  const kept = await prisma.event.findUniqueOrThrow({ where: { id: event.id }, include: { createdBy: true } });
  assert.equal(kept.createdBy.fullName, DELETED_NAME);
  void club;
  await prisma.event.delete({ where: { id: event.id } });
});

test("deleting also ends the person's other sessions, not only the one used", async () => {
  await makeStudent();
  // A second login from another device, issued two minutes before the deletion.
  const otherToken = app.jwt.sign({ sub: userId, role: "STUDENT", jti: randomUUID(), iat: Math.floor(Date.now() / 1000) - 120 });
  const res = await as("DELETE", "/api/users/me", { confirm: "DELETE" });
  assert.equal(res.statusCode, 200);
  const other = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: `${COOKIE_NAME}=${otherToken}` } });
  assert.equal(other.statusCode, 401, "the other device must be signed out too");
});

test("a deleted university ID is remembered and cannot sign in again for a fresh account", async () => {
  await makeStudent();
  const oldUniId = uniId;
  assert.equal((await as("DELETE", "/api/users/me", { confirm: "DELETE" })).statusCode, 200);
  assert.ok(await prisma.deletedIdentity.findUnique({ where: { idHash: identityHash(oldUniId) } }), "the deleted ID is recorded as hash");
  assert.equal(await prisma.user.count({ where: { uniId: oldUniId } }), 0);
  // The sign-in path check, with a demo persona whose ID is recorded as deleted.
  const personaUniId = (await prisma.user.findFirstOrThrow({ where: { uniId: "k100901" } }).catch(() => null))?.uniId ?? "k100901";
  await prisma.deletedIdentity.upsert({ where: { idHash: identityHash(personaUniId) }, update: {}, create: { idHash: identityHash(personaUniId) } });
  const res = await app.inject({ method: "POST", url: "/api/auth/k-number", payload: { kNumber: personaUniId } });
  assert.equal(res.statusCode, 403);
  await prisma.deletedIdentity.delete({ where: { idHash: identityHash(personaUniId) } });
});
