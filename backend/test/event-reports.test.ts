// Event moderation: rejection with a reason, reporting approved events, office decisions. Seeded database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../src/core/app.js";
import { prisma, redis } from "../src/core/db.js";
import { env } from "../src/core/env.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const cookies: Record<string, string> = {};
const ids: Record<string, string> = {};
const tag = `EVT-${Date.now()}`;

async function login(persona: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  cookies[persona] = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  ids[persona] = res.json().user.id;
}
const as = (persona: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie: cookies[persona] } });
const eventBody = (title: string) => ({
  title: `${tag} ${title}`,
  buildingId: "mensa",
  startTime: new Date(Date.now() + 3600e3).toISOString(),
  endTime: new Date(Date.now() + 7200e3).toISOString(),
  category: "LEISURE",
});
/** A club event is PENDING until the office approves it. The council publishes directly. */
const createApproved = async (title: string) => (await as("council", "POST", "/api/events", eventBody(title))).json().event.id as string;
const createPending = async (title: string) => (await as("club", "POST", "/api/events", eventBody(title))).json().event.id as string;

before(async () => {
  for (const p of ["student", "student2", "student3", "club", "council", "office"]) await login(p);
});
after(async () => {
  await prisma.event.deleteMany({ where: { title: { startsWith: tag } } });
  await app.close();
  await redis.quit().catch(() => undefined);
});

test("rejecting needs a reason; OTHER needs a note; the creator sees the reason; approving clears it", async () => {
  const id = await createPending("rejection");
  assert.equal((await as("office", "PATCH", `/api/events/${id}/status`, { status: "REJECTED" })).statusCode, 400, "no reason");
  assert.equal((await as("office", "PATCH", `/api/events/${id}/status`, { status: "REJECTED", reason: "OTHER" })).statusCode, 400, "OTHER without note");
  assert.equal((await as("office", "PATCH", `/api/events/${id}/status`, { status: "REJECTED", reason: "NOPE" })).statusCode, 400, "unknown reason");
  assert.equal((await as("club", "PATCH", `/api/events/${id}/status`, { status: "APPROVED" })).statusCode, 403);

  const rejected = await as("office", "PATCH", `/api/events/${id}/status`, { status: "REJECTED", reason: "MISLEADING", note: "  Wrong room named.  " });
  assert.equal(rejected.statusCode, 200);
  assert.equal(rejected.json().event.rejectionReason, "MISLEADING");
  assert.equal(rejected.json().event.rejectionNote, "Wrong room named.");
  const mine = (await as("club", "GET", "/api/events")).json().events.find((e: { id: string }) => e.id === id);
  assert.equal(mine.rejectionReason, "MISLEADING", "creator sees why");

  const approved = await as("office", "PATCH", `/api/events/${id}/status`, { status: "APPROVED" });
  assert.equal(approved.json().event.rejectionReason, null, "approval clears the reason");
  assert.equal(approved.json().event.rejectionNote, null);
});

test("students can report approved events; not their own, not pending, not twice; reason text required for OTHER", async () => {
  const id = await createApproved("report");
  assert.equal((await as("student", "POST", `/api/events/${id}/reports`, { reason: "OTHER" })).statusCode, 400, "OTHER needs a note");
  assert.equal((await as("council", "POST", `/api/events/${id}/reports`, { reason: "SPAM" })).statusCode, 400, "own event");
  const pending = await createPending("report-pending");
  assert.equal((await as("student", "POST", `/api/events/${pending}/reports`, { reason: "SPAM" })).statusCode, 404, "pending events are not reportable");
  assert.equal((await as("student", "POST", `/api/events/%00/reports`, { reason: "SPAM" })).statusCode, 400, "malformed id");

  assert.equal((await as("student", "POST", `/api/events/${id}/reports`, { reason: "SPAM" })).statusCode, 201);
  assert.equal((await as("student", "POST", `/api/events/${id}/reports`, { reason: "SPAM" })).statusCode, 409, "one report per user");
  assert.equal((await as("student2", "POST", `/api/events/${id}/reports`, { reason: "OTHER", note: "Looks fake." })).statusCode, 201);
});

test("office sees the queue; dismissing closes one report; the reporter sees the outcome", async () => {
  const id = await createApproved("dismiss");
  await as("student", "POST", `/api/events/${id}/reports`, { reason: "SPAM" });
  await as("student2", "POST", `/api/events/${id}/reports`, { reason: "SPAM" });
  const queue = (await as("office", "GET", "/api/event-reports")).json().reports as { id: string; event: { id: string } }[];
  const mineOpen = queue.filter((r) => r.event.id === id);
  assert.equal(mineOpen.length, 2);
  assert.equal((await as("student", "GET", "/api/event-reports")).statusCode, 403);

  assert.equal((await as("office", "PATCH", `/api/event-reports/${mineOpen[0].id}`, { action: "DISMISS" })).statusCode, 200);
  assert.equal((await as("office", "PATCH", `/api/event-reports/${mineOpen[0].id}`, { action: "DISMISS" })).statusCode, 404, "already closed");
  const after1 = (await as("office", "GET", "/api/event-reports")).json().reports.filter((r: { event: { id: string } }) => r.event.id === id);
  assert.equal(after1.length, 1, "the other report is still open");

  const mine = (await as("student", "GET", "/api/event-reports/mine")).json().reports as { event: { id: string }; status: string; outcome: string | null }[];
  const report = mine.find((r) => r.event.id === id);
  assert.equal(report?.status, "CLOSED");
  assert.equal(report?.outcome, "DISMISSED");
  // the event itself is untouched
  assert.equal((await as("student", "GET", "/api/events")).json().events.find((e: { id: string }) => e.id === id)?.status, "APPROVED");
});

test("removing an event rejects it with a reason and closes all its open reports; students stop seeing it", async () => {
  const id = await createApproved("remove");
  await as("student", "POST", `/api/events/${id}/reports`, { reason: "UNSAFE" });
  await as("student2", "POST", `/api/events/${id}/reports`, { reason: "MISLEADING" });
  const report = (await as("office", "GET", "/api/event-reports")).json().reports.find((r: { event: { id: string } }) => r.event.id === id);

  assert.equal((await as("office", "PATCH", `/api/event-reports/${report.id}`, { action: "REMOVE", reason: "OTHER" })).statusCode, 400, "note required");
  assert.equal((await as("office", "PATCH", `/api/event-reports/${report.id}`, { action: "REMOVE", reason: "INAPPROPRIATE", note: "Unsafe announcement." })).statusCode, 200);

  const visible = (await as("student", "GET", "/api/events")).json().events.map((e: { id: string }) => e.id);
  assert.ok(!visible.includes(id), "removed event is hidden from others");
  const creatorView = (await as("council", "GET", "/api/events")).json().events.find((e: { id: string }) => e.id === id);
  assert.equal(creatorView.status, "REJECTED");
  assert.equal(creatorView.rejectionReason, "INAPPROPRIATE");
  assert.equal(creatorView.rejectionNote, "Unsafe announcement.");
  const outcomes = (await as("student2", "GET", "/api/event-reports/mine")).json().reports.filter((r: { event: { id: string } }) => r.event.id === id);
  assert.equal(outcomes[0].outcome, "REMOVED");
  assert.equal((await as("student", "GET", "/api/event-reports/mine")).json().reports.find((r: { event: { id: string } }) => r.event.id === id).outcome, "REMOVED");
  assert.equal((await as("office", "PATCH", `/api/event-reports/${report.id}`, { action: "DISMISS" })).statusCode, 404, "nothing left open");
});
