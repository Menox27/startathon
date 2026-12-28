// DM safety: blocks, reports, deleting own messages, rate limits, age rule, professor policy. Seeded database and Redis.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma, redis } from "../src/core/db.js";
import { env } from "../src/core/env.js";
import { sendMessage } from "../src/domain/messages.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const cookies: Record<string, string> = {};
const ids: Record<string, string> = {};
const thisYear = new Date().getFullYear();

async function login(persona: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  cookies[persona] = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  ids[persona] = res.json().user.id;
}
const as = (persona: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie: cookies[persona] } });
const dm = (from: string, to: string) => as(from, "POST", "/api/chats", { type: "DIRECT", userId: ids[to] });
const send = (roomId: string, from: string, body: string) => sendMessage(app.io, roomId, ids[from], body);

before(async () => {
  for (const p of ["student", "student2", "student3", "newStudent", "prof", "prof2", "office"]) await login(p);
  await prisma.block.deleteMany({});
  await prisma.report.deleteMany({});
  await prisma.user.update({ where: { id: ids.prof2 }, data: { dmPolicy: "ALL" } });
  await prisma.user.update({ where: { id: ids.student3 }, data: { birthYear: thisYear - 21 } });
  await redis.del(`rl:msg:${ids.student}`, `rl:msg:${ids.student2}`, `rl:msg:${ids.student3}`);
  await as("prof2", "DELETE", "/api/presence");
});
after(async () => {
  await prisma.block.deleteMany({});
  await prisma.user.update({ where: { id: ids.prof2 }, data: { dmPolicy: "ALL" } });
  await prisma.user.update({ where: { id: ids.student3 }, data: { birthYear: thisYear - 21 } });
  await as("prof2", "DELETE", "/api/presence");
  await redis.del(`rl:msg:${ids.student}`, `rl:msg:${ids.student2}`, `rl:msg:${ids.student3}`, `rl:dm:${ids.student}`);
  await app.close();
});

test("adult students can message each other", async () => {
  const room = (await dm("student", "student2")).json().id;
  assert.ok(room);
  assert.equal((await send(room, "student", "hallo")).ok, true);
});

test("a block stops messages both ways and new conversations; unblocking restores them", async () => {
  const room = (await dm("student", "student2")).json().id;
  assert.equal((await as("student", "POST", "/api/blocks", { userId: ids.student2 })).statusCode, 200);
  assert.deepEqual(await send(room, "student2", "hi"), { ok: false, error: "You can't message this person." });
  assert.deepEqual(await send(room, "student", "hi"), { ok: false, error: "You can't message this person." });
  assert.equal((await dm("student2", "student")).statusCode, 403);
  assert.equal((await as("student", "DELETE", `/api/blocks/${ids.student2}`)).statusCode, 200);
  assert.equal((await send(room, "student2", "back")).ok, true);
});

test("blocked people disappear from the directory in both directions", async () => {
  await as("student", "POST", "/api/blocks", { userId: ids.student2 });
  const seenByStudent = (await as("student", "GET", "/api/users?q=Lena")).json().users.map((u: { id: string }) => u.id);
  assert.ok(!seenByStudent.includes(ids.student2));
  const seenByLena = (await as("student2", "GET", "/api/users?q=Max")).json().users.map((u: { id: string }) => u.id);
  assert.ok(!seenByLena.includes(ids.student), "the blocked side can't see the blocker either");
  await as("student", "DELETE", `/api/blocks/${ids.student2}`);
});

test("blocking yourself is refused, an unknown user is 404, and the block list shows only your own blocks", async () => {
  assert.equal((await as("student", "POST", "/api/blocks", { userId: ids.student })).statusCode, 400);
  assert.equal((await as("student", "POST", "/api/blocks", { userId: "nobody-here" })).statusCode, 404);
  await as("student3", "POST", "/api/blocks", { userId: ids.student2 });
  const mine = (await as("student", "GET", "/api/blocks")).json().blocks;
  assert.ok(!mine.some((b: { id: string }) => b.id === ids.student2), "student3's block is not in student's list");
  await as("student3", "DELETE", `/api/blocks/${ids.student2}`);
});

test("under 18 and unknown age: no direct messages at all", async () => {
  await prisma.user.update({ where: { id: ids.student3 }, data: { birthYear: thisYear - 16 } });
  assert.equal((await dm("student", "student3")).statusCode, 403);
  await prisma.user.update({ where: { id: ids.student3 }, data: { birthYear: thisYear - 21 } });
  assert.equal((await dm("student", "newStudent")).statusCode, 403, "no birth year counts as under 18");
  assert.equal((await dm("newStudent", "student")).statusCode, 403);
});

test("professor policy: OFF refuses everyone; OPEN_ONLY needs a green status", async () => {
  assert.equal((await as("prof2", "PATCH", "/api/users/me/dm-policy", { dmPolicy: "OFF" })).statusCode, 200);
  assert.equal((await dm("student", "prof2")).statusCode, 403);
  assert.equal((await as("student", "PATCH", "/api/users/me/dm-policy", { dmPolicy: "ALL" })).statusCode, 403, "only professors set the policy");

  await as("prof2", "PATCH", "/api/users/me/dm-policy", { dmPolicy: "OPEN_ONLY" });
  await as("prof2", "POST", "/api/presence/professor", { buildingId: "elektrotechnik", status: "MESSAGE", visibility: "ALL", ttlMinutes: 60 });
  assert.equal((await dm("student", "prof2")).statusCode, 403, "yellow is not enough");
  await as("prof2", "POST", "/api/presence/professor", { buildingId: "elektrotechnik", status: "OPEN", visibility: "ALL", ttlMinutes: 60 });
  assert.equal((await dm("student", "prof2")).statusCode, 201, "green: allowed");

  await as("prof2", "PATCH", "/api/users/me/dm-policy", { dmPolicy: "ALL" });
  assert.equal((await dm("student", "prof2")).statusCode, 201);
  await as("prof2", "DELETE", "/api/presence");
});

test("message rate limit: 20 per minute, the 21st is refused", async () => {
  const room = (await dm("student", "student2")).json().id;
  await redis.del(`rl:msg:${ids.student}`);
  for (let i = 0; i < 20; i++) assert.equal((await send(room, "student", `m${i}`)).ok, true, `message ${i}`);
  assert.deepEqual(await send(room, "student", "one too many"), { ok: false, error: "Too many messages. Please wait a minute." });
  await redis.del(`rl:msg:${ids.student}`);
});

test("reports: a member reports a message they received; the snapshot survives deletion; only office reads reports", async () => {
  const room = (await dm("student", "student2")).json().id;
  const sent = await send(room, "student2", "a message to report");
  assert.equal(sent.ok, true);
  const messageId = (sent as { message: { id: string } }).message.id;

  assert.equal((await as("student2", "POST", "/api/reports", { messageId, reason: "SPAM" })).statusCode, 400, "own message");
  const reported = await as("student", "POST", "/api/reports", { messageId, reason: "HARASSMENT", note: "x" });
  assert.equal(reported.statusCode, 201);

  // Not a member: a message in another room is invisible, so it can't be reported.
  const other = (await dm("student2", "student3")).json().id;
  const foreign = await send(other, "student3", "private to them");
  const foreignId = (foreign as { message: { id: string } }).message.id;
  assert.equal((await as("student", "POST", "/api/reports", { messageId: foreignId, reason: "SPAM" })).statusCode, 404);

  assert.equal((await as("student", "GET", "/api/reports")).statusCode, 403);
  const office = (await as("office", "GET", "/api/reports")).json().reports as { id: string; bodySnapshot: string }[];
  const report = office.find((r) => r.bodySnapshot === "a message to report");
  assert.ok(report, "office sees the reported text");

  // The sender deletes the original; the report still has the text the reporter saw.
  assert.equal((await as("student2", "DELETE", `/api/messages/${messageId}`)).statusCode, 200);
  assert.equal((await as("office", "GET", "/api/reports")).json().reports.find((r: { id: string }) => r.id === report.id).bodySnapshot, "a message to report");

  assert.equal((await as("office", "PATCH", `/api/reports/${report.id}`, { status: "CLOSED" })).statusCode, 200);
  assert.equal((await as("office", "PATCH", `/api/reports/${report.id}`, { status: "CLOSED" })).statusCode, 404);
});

test("only the sender can delete a message; others get not found", async () => {
  const room = (await dm("student", "student2")).json().id;
  const id = ((await send(room, "student", "delete me")) as { message: { id: string } }).message.id;
  assert.equal((await as("student2", "DELETE", `/api/messages/${id}`)).statusCode, 404);
  assert.equal((await as("student", "DELETE", `/api/messages/${id}`)).statusCode, 200);
  assert.equal((await as("student", "DELETE", `/api/messages/${id}`)).statusCode, 404);
});
