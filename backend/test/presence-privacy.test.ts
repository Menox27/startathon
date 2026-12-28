// Map privacy: check-in expiry, heartbeats need a check-in, counts rounded, demo numbers labelled. Seeded database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma, redis } from "../src/core/db.js";
import { env } from "../src/core/env.js";
import { CHECKIN_TTL_SECONDS, anonymize, clearPresence, presentUsers } from "../src/domain/presence.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const cookies: Record<string, string> = {};
const ids: Record<string, string> = {};

async function login(persona: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  cookies[persona] = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  ids[persona] = res.json().user.id;
}
const as = (persona: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie: cookies[persona] } });

before(async () => {
  for (const p of ["student", "student2", "prof"]) await login(p);
  await clearPresence(redis, ids.student);
  await redis.del(`presence:checkin:${ids.student}`);
});
after(async () => {
  await as("student", "DELETE", "/api/presence");
  await app.close();
});

test("the rounding rule: below 5 hidden, from 5 on shown in steps of 5", () => {
  for (const [n, want] of [[0, null], [4, null], [5, 5], [6, 5], [7, 5], [8, 10], [12, 10], [13, 15]] as const) {
    assert.equal(anonymize(n), want, `anonymize(${n})`);
  }
});

test("heartbeats are refused without a check-in, and nothing is recorded", async () => {
  const res = await as("student", "POST", "/api/presence/heartbeat", { buildingId: "bibliothek" });
  assert.equal(res.statusCode, 409);
  assert.match(res.json().error, /check in again/i);
  assert.deepEqual((await presentUsers(redis, ["bibliothek"])).bibliothek, []);
});

test("check-in starts a two-hour window; heartbeats keep it alive but do not extend it", async () => {
  const res = await as("student", "POST", "/api/presence/checkin", { buildingId: "bibliothek" });
  assert.equal(res.statusCode, 200);
  const ttl = await redis.ttl(`presence:checkin:${ids.student}`);
  assert.ok(ttl > CHECKIN_TTL_SECONDS - 10 && ttl <= CHECKIN_TTL_SECONDS, `ttl ${ttl}`);
  await redis.expire(`presence:checkin:${ids.student}`, 600); // pretend 1h50 have passed
  assert.equal((await as("student", "POST", "/api/presence/heartbeat", { buildingId: "bibliothek" })).statusCode, 200);
  const after = await redis.ttl(`presence:checkin:${ids.student}`);
  assert.ok(after <= 600 && after > 500, `heartbeat must not extend the check-in (ttl ${after})`);
  assert.deepEqual((await presentUsers(redis, ["bibliothek"])).bibliothek, [ids.student]);
});

test("when the check-in runs out, the student disappears from the map and must check in again", async () => {
  await redis.del(`presence:checkin:${ids.student}`); // what Redis does after two hours
  const res = await as("student", "POST", "/api/presence/heartbeat", { buildingId: "bibliothek" });
  assert.equal(res.statusCode, 409);
  assert.deepEqual((await presentUsers(redis, ["bibliothek"])).bibliothek, [], "presence cleared on expiry");
  assert.equal((await as("student", "POST", "/api/presence/checkin", { buildingId: "bibliothek" })).statusCode, 200, "a new check-in works");
});

test("leaving the opt-in (DELETE) also ends the check-in, so the next heartbeat is refused", async () => {
  await as("student", "DELETE", "/api/presence");
  assert.equal((await redis.exists(`presence:checkin:${ids.student}`)), 0);
  assert.equal((await as("student", "POST", "/api/presence/heartbeat", { buildingId: "bibliothek" })).statusCode, 409);
});

test("only students check in; professors cannot", async () => {
  assert.equal((await as("prof", "POST", "/api/presence/checkin", { buildingId: "bibliothek" })).statusCode, 403);
  assert.equal((await as("student", "POST", "/api/presence/checkin", { buildingId: "bibliothek", lat: 1, lng: 2 })).statusCode, 400, "no coordinates");
});

test("demo numbers are labelled as simulated on every match", async () => {
  env.DEMO_CROWD = "true";
  try {
    const buildings = (await as("student2", "GET", "/api/buildings")).json().buildings as { matches: { simulated: boolean; count: number }[] }[];
    const all = buildings.flatMap((b) => b.matches);
    assert.ok(all.length > 0, "demo mode produces matches");
    for (const m of all) {
      assert.equal(m.simulated, true);
      assert.equal(m.count % 5, 0, "rounded to steps of 5");
    }
  } finally {
    env.DEMO_CROWD = "false";
  }
  const real = (await as("student2", "GET", "/api/buildings")).json().buildings as { matches: { simulated: boolean }[] }[];
  assert.ok(real.flatMap((b) => b.matches).every((m) => m.simulated === false));
});
