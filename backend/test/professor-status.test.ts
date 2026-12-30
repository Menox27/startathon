// Manual professor status: expiry, visibility, note, validation. Uses the seeded database and Redis.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma, redis } from "../src/core/db.js";
import { env } from "../src/core/env.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const cookies: Record<string, string> = {};
const ids: Record<string, string> = {};

async function login(persona: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  assert.equal(res.statusCode, 200);
  cookies[persona] = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  ids[persona] = res.json().user.id;
}
const as = (persona: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie: cookies[persona] } });

const publish = (extra: object = {}) => ({ buildingId: "mensa", status: "OPEN", visibility: "ALL", ttlMinutes: 60, ...extra });

/** Professors (and only them) can see the status on a building. Returns the entries for `building` as the viewer sees them. */
async function seenBy(viewer: string, building = "mensa") {
  const res = await as(viewer, "GET", "/api/buildings");
  const b = res.json().buildings.find((x: { id: string }) => x.id === building);
  return (b.professors as { user: { id: string } }[]).map((p) => p.user.id);
}

before(async () => {
  for (const p of ["student", "prof", "prof2"]) await login(p);
  await as("prof", "DELETE", "/api/presence");
  await as("prof2", "DELETE", "/api/presence");
});
after(async () => {
  await as("prof", "DELETE", "/api/presence");
  await as("prof2", "DELETE", "/api/presence");
  await app.close();
});

test("invisible by default: no status until the professor publishes one", async () => {
  assert.equal((await as("prof", "GET", "/api/presence/professor/me")).json().status, null);
  assert.ok(!(await seenBy("student")).includes(ids.prof));
});

test("only professors can publish, and the status is shown only after publishing", async () => {
  assert.equal((await as("student", "POST", "/api/presence/professor", publish())).statusCode, 403);
  assert.equal((await as("student", "GET", "/api/presence/professor/me")).statusCode, 403);
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish())).statusCode, 200);
  assert.ok((await seenBy("student")).includes(ids.prof));
});

test("expiry: duration limits 30 min to 4 h, TTL in Redis matches the chosen duration", async () => {
  for (const ttlMinutes of [29, 241, 0, -30, 30.5, "60", null]) {
    assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ ttlMinutes }))).statusCode, 400, `ttl ${ttlMinutes}`);
  }
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ ttlMinutes: 30 }))).statusCode, 200);
  const ttl30 = await redis.ttl(`prof:${ids.prof}`);
  assert.ok(ttl30 > 1790 && ttl30 <= 1800, `ttl ${ttl30}`);
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ ttlMinutes: 240 }))).statusCode, 200);
  const ttl240 = await redis.ttl(`prof:${ids.prof}`);
  assert.ok(ttl240 > 14390 && ttl240 <= 14400, `ttl ${ttl240}`);
});

test("expiry is enforced: a status whose key has run out disappears from the map", async () => {
  await as("prof", "POST", "/api/presence/professor", publish());
  await redis.pexpire(`prof:${ids.prof}`, 200); // simulate the TTL running out
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!(await seenBy("student")).includes(ids.prof));
  assert.equal((await as("prof", "GET", "/api/presence/professor/me")).json().status, null);
});

test("visibility PROFESSORS: students don't see it, other professors do", async () => {
  await as("prof", "POST", "/api/presence/professor", publish({ visibility: "PROFESSORS" }));
  assert.ok(!(await seenBy("student")).includes(ids.prof));
  assert.ok((await seenBy("prof2")).includes(ids.prof));
});

test("note: up to 60 characters, invisible characters stripped, empty becomes null", async () => {
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ locationNote: "x".repeat(61) }))).statusCode, 400);
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ locationNote: "\u200B \u200B" }))).statusCode, 200);
  assert.equal((await as("prof", "GET", "/api/presence/professor/me")).json().status.locationNote, null);
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ locationNote: "  Office 2.14  " }))).statusCode, 200);
  assert.equal((await as("prof", "GET", "/api/presence/professor/me")).json().status.locationNote, "Office 2.14");
});

test("note: markup is rejected", async () => {
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ locationNote: "<b>Raum</b>" }))).statusCode, 400);
});

test("validation: unknown building, unknown visibility, coordinates or extra fields are rejected", async () => {
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ buildingId: "nowhere" }))).statusCode, 400);
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ visibility: "PUBLIC" }))).statusCode, 400);
  assert.equal((await as("prof", "POST", "/api/presence/professor", publish({ lat: 50.05, lng: 10.22 }))).statusCode, 400);
});

test("hiding removes the status immediately", async () => {
  await as("prof", "POST", "/api/presence/professor", publish());
  assert.ok((await seenBy("student")).includes(ids.prof));
  assert.equal((await as("prof", "DELETE", "/api/presence")).statusCode, 200);
  assert.ok(!(await seenBy("student")).includes(ids.prof));
  assert.equal((await as("prof", "GET", "/api/presence/professor/me")).json().status, null);
});

test("no history is kept in the database", async () => {
  // The professor status lives only in Redis; the database has no table for it.
  const tables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    "select table_name from information_schema.tables where table_schema = 'public'",
  );
  assert.ok(!tables.some((t) => /prof|presence|status/i.test(t.table_name)));
});
