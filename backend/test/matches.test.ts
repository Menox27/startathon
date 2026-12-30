// Matching suggestions end to end: batch, opt-in, reciprocity, minors, dismissal, sensitive events. Seeded database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma } from "../src/core/db.js";
import { env } from "../src/core/env.js";
import { computeMatchSuggestions } from "../src/domain/matching-batch.js";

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
const as = (persona: string, method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie: cookies[persona] } });
const matchesOf = async (persona: string) => (await as(persona, "GET", "/api/matches")).json().matches as { user: { id: string }; reason: string }[];

before(async () => {
  for (const p of ["student", "student2", "student3", "prof"]) await login(p);
  await computeMatchSuggestions(prisma);
});
after(async () => {
  await prisma.user.update({ where: { id: ids.student3 }, data: { birthYear: thisYear - 21, matchingOptIn: true } });
  await prisma.user.update({ where: { id: ids.student2 }, data: { matchingOptIn: true, matchingConsentAt: new Date() } });
  await prisma.matchSuggestion.updateMany({ data: { dismissedAt: null } });
  await computeMatchSuggestions(prisma);
  await app.close();
});

test("students see reciprocal suggestions with a reason and an age span, never the exact age or birth year", async () => {
  const list = await matchesOf("student");
  assert.ok(list.some((m) => m.user.id === ids.student3), "student sees student3");
  const raw = JSON.stringify((await as("student", "GET", "/api/matches")).json());
  assert.ok(list.every((m) => m.reason.length > 0));
  assert.ok(!raw.includes("birthYear") && !raw.includes("uniId") && !raw.includes("email"));
  assert.match(raw, /"ageRange":"\d{2}–\d{2}"/);
  // Reciprocity: the same pair is stored in both directions.
  assert.ok((await matchesOf("student3")).some((m) => m.user.id === ids.student));
});

test("non-students and people without opt-in get no suggestions", async () => {
  assert.deepEqual(await matchesOf("prof"), []);
  // student3 is a suggested pair (score above the threshold); student2 is not, by the formula.
  await as("student3", "PATCH", "/api/users/me/matching", { matchingOptIn: false });
  assert.ok(!(await matchesOf("student")).some((m) => m.user.id === ids.student3), "opted out: hidden at once, before any batch run");
  await as("student3", "PATCH", "/api/users/me/matching", { matchingOptIn: true });
  assert.ok((await matchesOf("student")).some((m) => m.user.id === ids.student3), "opted back in: visible again");
});

test("opt-in requires an adult age: no birth year or under 18 is refused", async () => {
  // student3 is adult here; a student without birth year (demo account) is refused.
  await login("newStudent");
  assert.equal((await as("newStudent", "PATCH", "/api/users/me/matching", { matchingOptIn: true })).statusCode, 400);
  assert.equal((await as("newStudent", "PATCH", "/api/users/me/matching", { matchingOptIn: false })).statusCode, 200);
  assert.equal((await as("student", "PATCH", "/api/users/me/matching", { matchingOptIn: "yes" })).statusCode, 400);
});

test("defence in depth: the batch itself skips anyone under 18, even if their opt-in is set", async () => {
  await prisma.user.update({ where: { id: ids.student3 }, data: { birthYear: thisYear - 16, matchingOptIn: true } });
  await computeMatchSuggestions(prisma);
  assert.ok(!(await matchesOf("student")).some((m) => m.user.id === ids.student3));
  await prisma.user.update({ where: { id: ids.student3 }, data: { birthYear: thisYear - 21 } });
  await computeMatchSuggestions(prisma);
  assert.ok((await matchesOf("student")).some((m) => m.user.id === ids.student3));
});

test("malformed ids are a 400, not a server error; only students can opt in", async () => {
  assert.equal((await as("student", "POST", "/api/matches/%00/dismiss")).statusCode, 400);
  assert.equal((await as("student", "POST", "/api/matches/..%2F..%2Fx/dismiss")).statusCode, 400);
  assert.equal((await as("prof", "PATCH", "/api/users/me/matching", { matchingOptIn: true })).statusCode, 403);
});

test("dismissing hides a suggestion, and it stays hidden after the next batch run", async () => {
  assert.equal((await as("student", "POST", `/api/matches/${ids.student3}/dismiss`)).statusCode, 200);
  assert.ok(!(await matchesOf("student")).some((m) => m.user.id === ids.student3));
  await computeMatchSuggestions(prisma);
  assert.ok(!(await matchesOf("student")).some((m) => m.user.id === ids.student3), "still hidden after a batch run");
  assert.equal((await as("student", "POST", `/api/matches/${ids.prof}/dismiss`)).statusCode, 404);
});

test("sensitive events never count: a shared sensitive event is absent from the reason", async () => {
  const building = await prisma.building.findFirstOrThrow();
  const event = await prisma.event.create({
    data: {
      title: "Sensitive Test Group", buildingId: building.id, status: "APPROVED", sensitive: true,
      startTime: new Date(), endTime: new Date(Date.now() + 3600e3), createdById: ids.prof,
      attendees: { create: [{ userId: ids.student }, { userId: ids.student3 }] },
    },
  });
  try {
    await computeMatchSuggestions(prisma);
    const row = await prisma.matchSuggestion.findFirst({ where: { ownerId: ids.student, otherId: ids.student3 } });
    assert.ok(row, "pair still scored on the other terms");
    assert.ok(!row.reason.includes("Sensitive Test Group"));
  } finally {
    await prisma.event.delete({ where: { id: event.id } });
    await prisma.matchSuggestion.updateMany({ data: { dismissedAt: null } });
    await computeMatchSuggestions(prisma);
  }
});
