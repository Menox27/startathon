// Timetable import API: health check, dry run, UID upsert, removal, ownership. Seeded database.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { addDays, addHours } from "date-fns";
import { buildApp } from "../src/core/app.js";
import { prisma } from "../src/core/db.js";
import { env } from "../src/core/env.js";
import { storageUid } from "../src/domain/ical.js";

env.DEMO_CROWD = "false";
const app = await buildApp();
const cookies: Record<string, string> = {};
const ids: Record<string, string> = {};
const ics = (events: { uid: string; title: string; day: number }[]) => {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const body = events
    .map(({ uid, title, day }) => {
      const s = addHours(addDays(new Date(), day), 0);
      return `BEGIN:VEVENT\nUID:${uid}\nDTSTART:${stamp(s)}\nDTEND:${stamp(addHours(s, 1))}\nSUMMARY:${title}\nEND:VEVENT`;
    })
    .join("\n");
  return `BEGIN:VCALENDAR\nVERSION:2.0\n${body}\nEND:VCALENDAR`;
};
const three = [
  { uid: "T-1", title: "Mathe", day: 2 },
  { uid: "T-2", title: "Labor", day: 3 },
  { uid: "T-3", title: "Seminar", day: 4 },
];

async function login(persona: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/mock-sso", payload: { persona } });
  cookies[persona] = res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  ids[persona] = res.json().user.id;
}
const as = (persona: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie: cookies[persona] } });

before(async () => {
  for (const p of ["student", "student2", "newStudent", "prof"]) await login(p);
  await prisma.scheduleEntry.deleteMany({});
  await prisma.user.update({ where: { id: ids.newStudent }, data: { program: null } });
});
after(async () => {
  await prisma.scheduleEntry.deleteMany({});
  await prisma.user.update({ where: { id: ids.newStudent }, data: { program: "Elektrotechnik" } });
  await app.close();
});

test("only students import; a program is needed first", async () => {
  assert.equal((await as("prof", "POST", "/api/schedule/import", { ics: ics(three) })).statusCode, 403);
  const noProgram = await as("newStudent", "POST", "/api/schedule/import", { ics: ics(three) });
  assert.equal(noProgram.statusCode, 400);
  assert.match(noProgram.json().error, /programme/);
});

test("a broken file gets a 422 with the health report, and nothing is stored", async () => {
  await prisma.user.update({ where: { id: ids.student }, data: { program: "Elektrotechnik" } });
  const res = await as("student", "POST", "/api/schedule/import", { ics: "not a calendar" });
  assert.equal(res.statusCode, 422);
  assert.match(res.json().details.errors[0], /not an iCalendar/);
  assert.equal((await as("student", "GET", "/api/schedule")).json().entries.length, 0);
});

test("dry run reports what would change and stores nothing", async () => {
  const res = await as("student", "POST", "/api/schedule/import", { ics: ics(three), dryRun: true });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().dryRun, true);
  assert.deepEqual([res.json().report.counts.created, res.json().report.counts.updated], [3, 0]);
  assert.equal((await as("student", "GET", "/api/schedule")).json().entries.length, 0);
});

test("import stores the lessons; importing the same file again updates them and creates nothing", async () => {
  const first = await as("student", "POST", "/api/schedule/import", { ics: ics(three) });
  assert.equal(first.statusCode, 200);
  assert.deepEqual([first.json().report.counts.created, first.json().report.counts.updated], [3, 0]);
  const again = await as("student", "POST", "/api/schedule/import", { ics: ics(three) });
  assert.deepEqual([again.json().report.counts.created, again.json().report.counts.updated, again.json().report.counts.removed], [0, 3, 0]);
  assert.equal(await prisma.scheduleEntry.count({ where: { userId: ids.student } }), 3, "no duplicates");
});

test("a lesson that disappears from the file is removed; a changed title is updated", async () => {
  const changed = ics([
    { uid: "T-1", title: "Mathe (verlegt)", day: 2 },
    { uid: "T-3", title: "Seminar", day: 4 },
  ]);
  const res = await as("student", "POST", "/api/schedule/import", { ics: changed });
  assert.equal(res.json().report.counts.removed, 1);
  const entries = (await as("student", "GET", "/api/schedule")).json().entries as { title: string }[];
  assert.deepEqual(entries.map((e) => e.title), ["Mathe (verlegt)", "Seminar"]);
});

test("the timetable is private: another student sees none of it", async () => {
  assert.equal((await as("student2", "GET", "/api/schedule")).json().entries.length, 0);
});

test("delete removes every imported entry", async () => {
  const res = await as("student", "DELETE", "/api/schedule");
  assert.equal(res.json().removed, 2);
  assert.equal((await as("student", "GET", "/api/schedule")).json().entries.length, 0);
});

test("a calendar with no lessons in the supported range is refused and keeps the stored timetable", async () => {
  await as("student", "POST", "/api/schedule/import", { ics: ics(three) });
  const before = (await as("student", "GET", "/api/schedule")).json().entries.length;
  assert.equal(before, three.length, "precondition: a timetable is stored");
  const outside = ics([
    { uid: "OLD-1", title: "Vergangen", day: -400 },
    { uid: "FAR-1", title: "Weit weg", day: 400 },
  ]);
  const res = await as("student", "POST", "/api/schedule/import", { ics: outside });
  assert.equal(res.statusCode, 422);
  assert.equal((await as("student", "GET", "/api/schedule")).json().entries.length, before);
});

test("a skipped lesson that is still in the calendar is kept; only a lesson gone from the file is removed", async () => {
  await as("student", "POST", "/api/schedule/import", { ics: ics(three) });
  // T-1 usable; T-2 recurring (skipped by the parser, but still in the file); T-3 is gone from the file.
  const mixed = [
    "BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:T-1", `DTSTART:${stampAt(2)}`, `DTEND:${stampAt(2, 1)}`, "SUMMARY:Mathe", "END:VEVENT",
    "BEGIN:VEVENT", "UID:T-2", `DTSTART:${stampAt(3)}`, `DTEND:${stampAt(3, 1)}`, "RRULE:FREQ=WEEKLY", "SUMMARY:Labor", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const res = await as("student", "POST", "/api/schedule/import", { ics: mixed });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().report.counts.removed, 1);
  const uids = (await prisma.scheduleEntry.findMany({ where: { userId: ids.student }, select: { uid: true } })).map((e) => e.uid).sort();
  assert.deepEqual(uids, [storageUid("T-1"), storageUid("T-2")].sort());
});

/** Timestamp `day` days from now, optionally `hours` later, in iCalendar UTC form. */
function stampAt(day: number, hours = 0) {
  return addHours(addDays(new Date(), day), hours).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
}
