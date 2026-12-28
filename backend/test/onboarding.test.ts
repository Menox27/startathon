// Onboarding + K-number demo login. Uses the seeded database; resets the demo account in `before`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma } from "../src/core/db.js";
import { env } from "../src/core/env.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const NEW_UNI_ID = "k100901"; // PERSONAS.newStudent
const thisYear = new Date().getFullYear();

let cookie = "";
const send = (url: string, payload: object, method: "POST" | "PATCH" = "POST") =>
  app.inject({ method, url, payload, headers: cookie ? { cookie } : undefined });

const validBody = (extra: object = {}) => ({
  birthYear: thisYear - 20,
  program: "Mechatronik B.Eng.",
  interests: ["TECH", "SPORTS"],
  languages: [{ code: "de", level: "C1" }, { code: "en", level: "B2" }],
  matchingOptIn: false,
  termsAccepted: true,
  ...extra,
});

/** Puts the demo account back into its fresh, not-onboarded state. */
const resetDemoAccount = () =>
  prisma.user.update({
    where: { uniId: NEW_UNI_ID },
    data: { onboardedAt: null, birthYear: null, program: null, languages: [], matchingOptIn: false, matchingConsentAt: null, termsAcceptedAt: null, interests: [] },
  });

before(resetDemoAccount);
after(async () => {
  await resetDemoAccount(); // leave the wizard available for the next demo
  await app.close();
});

test("K-number login: unknown numbers are rejected, the demo account signs in unboarded", async () => {
  assert.equal((await send("/api/auth/k-number", { kNumber: "k999999" })).statusCode, 404);
  const res = await send("/api/auth/k-number", { kNumber: "K100901" }); // case-insensitive
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().user.onboardedAt, null);
  cookie = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
});

test("onboarding: age under 16 is rejected and nothing is saved", async () => {
  const res = await send("/api/users/me/onboarding", validBody({ birthYear: thisYear - 15 }));
  assert.equal(res.statusCode, 400);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { uniId: NEW_UNI_ID } })).onboardedAt, null);
});

test("onboarding: future birth year is rejected", async () => {
  assert.equal((await send("/api/users/me/onboarding", validBody({ birthYear: thisYear + 1 }))).statusCode, 400);
});

test("onboarding: free-text or unknown interests, languages and extra fields are rejected", async () => {
  assert.equal((await send("/api/users/me/onboarding", validBody({ interests: ["POLITICS"] }))).statusCode, 400);
  assert.equal((await send("/api/users/me/onboarding", validBody({ languages: [{ code: "xx", level: "B1" }] }))).statusCode, 400);
  assert.equal((await send("/api/users/me/onboarding", validBody({ languages: [{ code: "de", level: "D9" }] }))).statusCode, 400);
  assert.equal((await send("/api/users/me/onboarding", validBody({ languages: [] }))).statusCode, 400);
  assert.equal((await send("/api/users/me/onboarding", validBody({ religion: "x" }))).statusCode, 400);
});

test("onboarding: terms must be accepted", async () => {
  assert.equal((await send("/api/users/me/onboarding", validBody({ termsAccepted: false }))).statusCode, 400);
});

test("onboarding: 17-year-old can't opt into matching (forced off, no consent timestamp)", async () => {
  const res = await send("/api/users/me/onboarding", validBody({ birthYear: thisYear - 17, matchingOptIn: true }));
  assert.equal(res.statusCode, 200);
  const user = res.json().user;
  assert.equal(user.matchingOptIn, false);
  assert.equal(user.matchingConsentAt, null);
  assert.ok(user.onboardedAt);
  assert.equal(user.birthYear, thisYear - 17);
});

test("onboarding: 20-year-old opts into matching, consent is timestamped, languages are stored", async () => {
  const res = await send("/api/users/me/onboarding", validBody({ matchingOptIn: true }));
  assert.equal(res.statusCode, 200);
  const user = res.json().user;
  assert.equal(user.matchingOptIn, true);
  assert.ok(user.matchingConsentAt);
  assert.deepEqual(user.languages, [{ code: "de", level: "C1" }, { code: "en", level: "B2" }]);
  assert.deepEqual(user.interests.sort(), ["SPORTS", "TECH"]);
  const me = await app.inject({ url: "/api/auth/me", headers: { cookie } });
  assert.equal(me.json().user.program, "Mechatronik B.Eng.");
});


test("onboarding: zero-width-only program is rejected, duplicate language codes are rejected", async () => {
  assert.equal((await send("/api/users/me/onboarding", validBody({ program: "\u200B\u200B" }))).statusCode, 400);
  assert.equal(
    (await send("/api/users/me/onboarding", validBody({ languages: [{ code: "de", level: "A1" }, { code: "de", level: "B2" }] }))).statusCode,
    400,
  );
});

test("onboarding: re-submitting keeps the first consent timestamps and onboardedAt", async () => {
  const first = (await send("/api/users/me/onboarding", validBody({ matchingOptIn: true }))).json().user;
  await new Promise((r) => setTimeout(r, 20));
  const second = (await send("/api/users/me/onboarding", validBody({ matchingOptIn: true, program: "Mechatronics M.Sc." }))).json().user;
  assert.equal(second.termsAcceptedAt, first.termsAcceptedAt);
  assert.equal(second.onboardedAt, first.onboardedAt);
  assert.equal(second.matchingConsentAt, first.matchingConsentAt);
  assert.equal(second.program, "Mechatronics M.Sc.");
  // Withdrawing matching clears its consent timestamp.
  const off = (await send("/api/users/me/onboarding", validBody({ matchingOptIn: false }))).json().user;
  assert.equal(off.matchingOptIn, false);
  assert.equal(off.matchingConsentAt, null);
});
