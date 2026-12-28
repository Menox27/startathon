// Timetable parser: unit tests with a fixed "now" and the local fixture file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { MAX_EVENTS, parseIcs, storageUid, zonedToUtc } from "../src/domain/ical.js";

const fixture = readFileSync(fileURLToPath(new URL("../src/fixtures/timetable.ics", import.meta.url)), "utf8");
const NOW = new Date("2026-12-09T12:00:00Z");

test("Europe/Berlin wall time becomes the right UTC instant, winter and summer", () => {
  assert.equal(new Date(zonedToUtc("Europe/Berlin", 2026, 12, 14, 8, 15, 0)).toISOString(), "2026-12-14T07:15:00.000Z");
  assert.equal(new Date(zonedToUtc("Europe/Berlin", 2026, 7, 1, 10, 0, 0)).toISOString(), "2026-07-01T08:00:00.000Z");
});

test("fixture: usable entries are read, recurring/cancelled/broken ones are reported, not guessed", () => {
  const r = parseIcs(fixture, NOW);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.events.map((e) => [e.uid, e.start.toISOString(), e.end.toISOString()]),
    [
      [storageUid("ws26-ET-101-20261214@thws-test"), "2026-12-14T07:15:00.000Z", "2026-12-14T08:45:00.000Z"],
      [storageUid("ws26-ET-102-20261215@thws-test"), "2026-12-15T09:00:00.000Z", "2026-12-15T10:30:00.000Z"],
      [storageUid("ws26-ET-103-20261216@thws-test"), "2026-12-16T12:00:00.000Z", "2026-12-16T13:15:00.000Z"],
    ],
  );
  assert.equal(r.counts.seen, 6);
  assert.equal(r.counts.usable, 3);
  assert.equal(r.counts.skipped, 2, "one recurring entry and one end-before-start entry");
  assert.ok(r.warnings.some((w) => /recurring/.test(w)));
  assert.ok(r.warnings.some((w) => /cancelled/.test(w)));
});

test("text is unescaped and cleaned; the description is not stored", () => {
  const e = parseIcs(fixture, NOW).events[0];
  assert.equal(e.title, "Mathematik 2, Übung");
  assert.equal(e.location, "H 1.01; Hauptgebäude");
});

test("not a calendar, empty calendar and oversized files are errors", () => {
  assert.equal(parseIcs("hello", NOW).ok, false);
  assert.match(parseIcs("hello", NOW).errors[0], /not an iCalendar/);
  const empty = "BEGIN:VCALENDAR\nEND:VCALENDAR";
  assert.match(parseIcs(empty, NOW).errors.join(" "), /No usable entries/);
  assert.match(parseIcs("x".repeat(1_000_001), NOW).errors[0], /too large/);
});

test("too many entries is refused", () => {
  const ev = "BEGIN:VEVENT\nUID:x\nDTSTART:20261214T080000Z\nDTEND:20261214T090000Z\nEND:VEVENT\n";
  const big = `BEGIN:VCALENDAR\n${ev.repeat(MAX_EVENTS + 1)}END:VCALENDAR`;
  assert.match(parseIcs(big, NOW).errors[0], /Too many entries/);
});

test("entries outside the window (30 days back, a year ahead) are not stored", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT", "UID:old", "DTSTART:20260101T080000Z", "DTEND:20260101T090000Z", "END:VEVENT",
    "BEGIN:VEVENT", "UID:far", "DTSTART:20280101T080000Z", "DTEND:20280101T090000Z", "END:VEVENT",
    "BEGIN:VEVENT", "UID:now", "DTSTART:20261210T080000Z", "DTEND:20261210T090000Z", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const r = parseIcs(ics, NOW);
  assert.deepEqual(r.events.map((e) => e.uid), [storageUid("now")]);
  assert.equal(r.counts.outsideWindow, 2);
});

test("duplicate UIDs and all-day entries are skipped with a warning", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT", "UID:dup", "DTSTART:20261214T080000Z", "DTEND:20261214T090000Z", "END:VEVENT",
    "BEGIN:VEVENT", "UID:dup", "DTSTART:20261214T100000Z", "DTEND:20261214T110000Z", "END:VEVENT",
    "BEGIN:VEVENT", "UID:day", "DTSTART;VALUE=DATE:20261214", "DTEND;VALUE=DATE:20261215", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const r = parseIcs(ics, NOW);
  assert.equal(r.events.length, 1);
  assert.ok(r.warnings.some((w) => /Duplicate/.test(w)));
  assert.ok(r.warnings.some((w) => /all-day/.test(w)));
});

test("unsupported time zones are skipped, not guessed", () => {
  const ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:ny\nDTSTART;TZID=America/New_York:20261214T080000\nDTEND;TZID=America/New_York:20261214T090000\nEND:VEVENT\nEND:VCALENDAR";
  const r = parseIcs(ics, NOW);
  assert.equal(r.events.length, 0);
  assert.equal(r.counts.skipped, 1);
});

test("folded lines are joined before reading", () => {
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:fold\r\nDTSTART:20261214T080000Z\r\nDTEND:20261214T090000Z\r\nSUMMARY:Very long\r\n  title\r\nEND:VEVENT\r\nEND:VCALENDAR";
  assert.equal(parseIcs(ics, NOW).events[0].title, "Very long title"); // one folding space is removed, the second belongs to the text
});

test("an impossible date such as 31 February is skipped, not moved to another day", () => {
  const text = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:FEB-31\nDTSTART:20270231T100000\nDTEND:20270231T120000\nSUMMARY:Gibt es nicht\nEND:VEVENT\nEND:VCALENDAR";
  const report = parseIcs(text, new Date(2026, 11, 9));
  assert.equal(report.events.length, 0);
  assert.equal(report.counts.skipped, 1);
});

test("two lessons whose UIDs differ only in inner whitespace stay two lessons", () => {
  const ev = (uid: string, day: string) => `BEGIN:VEVENT
UID:${uid}
DTSTART:${day}T100000
DTEND:${day}T120000
SUMMARY:${uid}
END:VEVENT`;
  const text = `BEGIN:VCALENDAR
VERSION:2.0
${ev("W  1", "20270105")}
${ev("W 1", "20270106")}
END:VCALENDAR`;
  const report = parseIcs(text, new Date(2026, 11, 9));
  assert.equal(report.events.length, 2);
  assert.notEqual(report.events[0].uid, report.events[1].uid);
});

test("two lessons whose UIDs only differ after 200 characters stay two lessons", () => {
  const prefix = "X".repeat(220);
  const ev = (suffix: string, day: string) => `BEGIN:VEVENT
UID:${prefix}${suffix}
DTSTART:${day}T100000
DTEND:${day}T120000
SUMMARY:${suffix}
END:VEVENT`;
  const text = `BEGIN:VCALENDAR
VERSION:2.0
${ev("A", "20270105")}
${ev("B", "20270106")}
END:VCALENDAR`;
  const report = parseIcs(text, new Date(2026, 11, 9));
  assert.equal(report.events.length, 2);
  assert.notEqual(report.events[0].uid, report.events[1].uid);
});

test("a skipped lesson (recurring rule) is still reported as present, so it is not treated as removed", () => {
  const text = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:RR-1\nDTSTART:20270105T100000\nDTEND:20270105T120000\nRRULE:FREQ=WEEKLY\nSUMMARY:Wiederkehrend\nEND:VEVENT\nBEGIN:VEVENT\nUID:OK-1\nDTSTART:20270106T100000\nDTEND:20270106T120000\nSUMMARY:Einmal\nEND:VEVENT\nEND:VCALENDAR";
  const report = parseIcs(text, new Date(2026, 11, 9));
  assert.equal(report.events.length, 1);
  assert.ok(report.presentUids.includes(storageUid("RR-1")), "the recurring lesson is still in the file");
  assert.ok(report.presentUids.includes(storageUid("OK-1")));
});
