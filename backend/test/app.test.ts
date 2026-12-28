// Integration test against the docker-compose Postgres/Redis. Run `npx prisma db seed` first.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma, redis } from "../src/core/db.js";
import { env } from "../src/core/env.js";
import { anonymize, clearPresence, recordHeartbeat } from "../src/domain/presence.js";

env.DEMO_CROWD = "false"; // tests assert exact head counts
const app = await buildApp();
const cookies: Record<string, string> = {};

async function login(persona: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  assert.equal(res.statusCode, 200);
  cookies[persona] = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  return res.json().user as { id: string };
}
const as = (persona: string, opts: { method?: "GET" | "POST" | "PATCH" | "DELETE"; url: string; payload?: object }) =>
  app.inject({ method: opts.method ?? "GET", url: opts.url, payload: opts.payload, headers: { cookie: cookies[persona] } });

const users: Record<string, { id: string }> = {};
before(async () => {
  for (const p of ["student", "student2", "student3", "club", "council", "office", "prof"]) users[p] = await login(p);
});
after(() => app.close());

test("k-anonymity threshold 5, shown rounded to steps of 5", () => {
  assert.equal(anonymize(4), null);
  assert.equal(anonymize(5), 5);
  assert.equal(anonymize(7), 5);
  assert.equal(anonymize(8), 10);
});

test("protected routes require a session", async () => {
  assert.equal((await app.inject({ url: "/api/buildings" })).statusCode, 401);
});

const eventBody = (extra: object = {}) => ({
  title: "Test", buildingId: "mensa", category: "LEISURE", startTime: new Date().toISOString(), endTime: new Date(Date.now() + 3600e3).toISOString(), ...extra,
});

test("students can't create events, clubs need approval, councils/profs/office publish directly", async () => {
  assert.equal((await as("student", { method: "POST", url: "/api/events", payload: eventBody() })).statusCode, 403);
  assert.equal((await as("prof", { method: "POST", url: "/api/events", payload: eventBody() })).json().event.status, "APPROVED");
  assert.equal((await as("council", { method: "POST", url: "/api/events", payload: eventBody() })).json().event.status, "APPROVED");
  const c = await as("club", { method: "POST", url: "/api/events", payload: eventBody() });
  assert.equal(c.json().event.status, "PENDING");
  const id = c.json().event.id;
  assert.ok(!(await as("student2", { url: "/api/events" })).json().events.some((e: { id: string }) => e.id === id));
  assert.equal((await as("council", { method: "PATCH", url: `/api/events/${id}/status`, payload: { status: "APPROVED" } })).statusCode, 403);
  assert.equal((await as("office", { method: "PATCH", url: `/api/events/${id}/status`, payload: { status: "APPROVED" } })).json().event.status, "APPROVED");
  assert.equal((await as("council", { method: "POST", url: "/api/events", payload: eventBody({ category: "PARTY" }) })).statusCode, 400);
});

test("recommendations: faculty, interests and joined groups", async () => {
  const ids = async (persona: string) =>
    (await as(persona, { url: "/api/recommendations" })).json().recommendations.map((r: { event: { id: string } }) => r.event.id);
  // council event: faculty MECHANICAL (from the council's SSO profile) and the council's channel as group
  const council = (await as("council", { method: "POST", url: "/api/events", payload: eventBody({ category: "STUDY" }) })).json().event;
  assert.equal(council.faculty, "MECHANICAL");
  assert.ok((await ids("student")).includes(council.id)); // Max studies mechanical engineering
  assert.ok(!(await ids("student3")).includes(council.id)); // Jonas: computer science, not in the group
  await as("student3", { method: "POST", url: `/api/chats/${council.group.id}/join` });
  assert.ok((await ids("student3")).includes(council.id)); // joined the group -> sees its events

  const music = (await as("office", { method: "POST", url: "/api/events", payload: eventBody({ tags: ["MUSIC"] }) })).json().event.id;
  assert.equal((await as("student3", { method: "PATCH", url: "/api/users/me/interests", payload: { interests: ["FLYING"] } })).statusCode, 400);
  await as("student3", { method: "PATCH", url: "/api/users/me/interests", payload: { interests: [] } });
  assert.ok(!(await ids("student3")).includes(music));
  await as("student3", { method: "PATCH", url: "/api/users/me/interests", payload: { interests: ["MUSIC"] } });
  assert.ok((await ids("student3")).includes(music));
});

test("courses: students see their faculty's timetable, professors what they teach", async () => {
  const titles = async (p: string) => (await as(p, { url: "/api/courses" })).json().courses.map((c: { title: string }) => c.title);
  assert.ok((await titles("student")).includes("Thermodynamics"));
  assert.ok(!(await titles("student")).includes("Databases"));
  assert.ok((await titles("prof")).every((t: string) => ["Thermodynamics", "Engineering Mechanics 2", "Engineering Mechanics 2 – Exercise", "Fluid Mechanics"].includes(t)));
  assert.deepEqual(await titles("club"), []);
});

test("private groups are invisible to non-members", async () => {
  const created = await as("student", { method: "POST", url: "/api/chats", payload: { type: "PRIVATE_GROUP", name: "Geheim" } });
  const id = created.json().id;
  const outsider = await as("student3", { url: "/api/chats" });
  const all = [...outsider.json().mine, ...outsider.json().publicChannels];
  assert.ok(!all.some((r: { id: string }) => r.id === id));
  assert.equal((await as("student3", { method: "POST", url: `/api/chats/${id}/join` })).statusCode, 404);
  assert.equal((await as("student3", { url: `/api/chats/${id}/messages` })).statusCode, 404);
  assert.equal((await as("student3", { method: "POST", url: `/api/chats/${id}/invite`, payload: { userId: users.student3.id } })).statusCode, 404);
  // a member invites -> now visible
  assert.equal((await as("student", { method: "POST", url: `/api/chats/${id}/invite`, payload: { userId: users.student3.id } })).statusCode, 200);
  assert.ok((await as("student3", { url: "/api/chats" })).json().mine.some((r: { id: string }) => r.id === id));
});

test("public channels: only CLUB/OFFICE create, anyone joins; DMs only between students", async () => {
  assert.equal((await as("student", { method: "POST", url: "/api/chats", payload: { type: "PUBLIC_CLUB", name: "X" } })).statusCode, 403);
  const id = (await as("club", { method: "POST", url: "/api/chats", payload: { type: "PUBLIC_CLUB", name: "Club X" } })).json().id;
  assert.equal((await as("student", { method: "POST", url: `/api/chats/${id}/join` })).statusCode, 200);
  assert.equal((await as("student", { method: "POST", url: "/api/chats", payload: { type: "DIRECT", userId: users.club.id } })).statusCode, 403);
  assert.equal((await as("student", { method: "POST", url: "/api/chats", payload: { type: "DIRECT", userId: users.prof.id } })).statusCode, 201);
  assert.equal((await as("prof", { method: "POST", url: "/api/chats", payload: { type: "PUBLIC_CLUB", name: "X" } })).statusCode, 403);
  assert.equal((await as("council", { method: "POST", url: "/api/chats", payload: { type: "PUBLIC_CLUB", name: "Council X" } })).statusCode, 201);
  const dm1 = await as("student", { method: "POST", url: "/api/chats", payload: { type: "DIRECT", userId: users.student2.id } });
  const dm2 = await as("student2", { method: "POST", url: "/api/chats", payload: { type: "DIRECT", userId: users.student.id } });
  assert.equal(dm1.json().id, dm2.json().id);
});

test("presence: building id only; viewers see only same-faculty / same-interest counts, from 5 people", async () => {
  await redis.del("presence:building:maschinenbau");
  assert.equal((await as("student", { method: "POST", url: "/api/presence/heartbeat", payload: { buildingId: "maschinenbau", lat: 1, lng: 2 } })).statusCode, 400);
  const matches = async (persona: string) =>
    (await as(persona, { url: "/api/buildings" })).json().buildings.find((b: { id: string }) => b.id === "maschinenbau").matches as { kind: string; key: string; count: number }[];
  // five mechanical-engineering students who all like MUSIC (seed-only accounts, so heartbeats go straight to redis)
  const crowd = await prisma.user.findMany({ where: { uniId: { startsWith: "s1001" } }, take: 5, orderBy: { uniId: "asc" } });
  await prisma.user.updateMany({ where: { id: { in: crowd.map((c) => c.id) } }, data: { interests: ["MUSIC"], faculty: "MECHANICAL" } });
  await as("student3", { method: "PATCH", url: "/api/users/me/interests", payload: { interests: ["MUSIC"] } });
  for (const c of crowd.slice(0, 4)) await recordHeartbeat(redis, c.id, "maschinenbau");
  assert.deepEqual(await matches("student"), []); // only 4 so far
  await recordHeartbeat(redis, crowd[4].id, "maschinenbau");
  assert.deepEqual(await matches("student"), [{ kind: "FACULTY", key: "MECHANICAL", count: 5, simulated: false }]); // Max: same faculty, no MUSIC
  assert.deepEqual(await matches("student3"), [{ kind: "INTEREST", key: "MUSIC", count: 5, simulated: false }]); // Jonas: CS, likes MUSIC
  await clearPresence(redis, crowd[4].id);
  assert.deepEqual(await matches("student"), []);
});

test("attend: only approved events, idempotent, withdraw", async () => {
  const body = { title: "Attend", buildingId: "mensa", startTime: new Date().toISOString(), endTime: new Date(Date.now() + 3600e3).toISOString() };
  const rejected = (await as("club", { method: "POST", url: "/api/events", payload: { ...body, category: "CLUB" } })).json().event.id;
  await as("office", { method: "PATCH", url: `/api/events/${rejected}/status`, payload: { status: "REJECTED", reason: "SPAM" } });
  assert.equal((await as("student2", { method: "POST", url: `/api/events/${rejected}/attend` })).statusCode, 404);
  const id = (await as("council", { method: "POST", url: "/api/events", payload: { ...body, category: "CLUB" } })).json().event.id;
  const names = (r: { json(): { event: { attendees: { user: { id: string } }[] } } }) => r.json().event.attendees.map((a) => a.user.id);
  await as("student2", { method: "POST", url: `/api/events/${id}/attend` });
  assert.deepEqual(names(await as("student2", { method: "POST", url: `/api/events/${id}/attend` })), [users.student2.id]);
  assert.deepEqual(names(await as("student2", { method: "DELETE", url: `/api/events/${id}/attend` })), []);
});

test("professors: named status per building, only for professors, cleared on opt-out", async () => {
  const visible = async () =>
    (await as("student", { url: "/api/buildings" })).json().buildings.flatMap((b: { id: string; professors: { user: { id: string }; status: string }[] }) =>
      b.professors.filter((p) => p.user.id === users.prof.id).map((p) => `${b.id}:${p.status}`),
    );
  assert.equal((await as("student", { method: "POST", url: "/api/presence/professor", payload: { buildingId: "mensa", status: "OPEN", visibility: "ALL", ttlMinutes: 60 } })).statusCode, 403);
  assert.equal((await as("prof", { method: "POST", url: "/api/presence/professor", payload: { buildingId: "mensa", status: "LOUD", visibility: "ALL", ttlMinutes: 60 } })).statusCode, 400);
  await as("prof", { method: "POST", url: "/api/presence/professor", payload: { buildingId: "mensa", status: "MESSAGE", visibility: "ALL", ttlMinutes: 60 } });
  assert.deepEqual(await visible(), ["mensa:MESSAGE"]);
  await as("prof", { method: "POST", url: "/api/presence/professor", payload: { buildingId: "rundbau", status: "BUSY", visibility: "ALL", ttlMinutes: 60 } });
  assert.deepEqual(await visible(), ["rundbau:BUSY"]);
  await as("prof", { method: "DELETE", url: "/api/presence" });
  assert.deepEqual(await visible(), []);
});
