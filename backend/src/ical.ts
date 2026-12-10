import { createHash } from "node:crypto";

/**
 * Minimal iCalendar (RFC 5545) reader for timetables. Reads VEVENTs with DTSTART/DTEND, UID, SUMMARY, LOCATION.
 * Not supported on purpose, and reported instead of guessed: recurrence rules (RRULE), all-day events, and
 * time zones other than UTC, Europe/Berlin (floating times are read as Europe/Berlin).
 */

export const MAX_ICS_CHARS = 1_000_000;
export const MAX_EVENTS = 500;
const HOME_ZONE = "Europe/Berlin";
/** Entries older than this, or further ahead than this, are not stored. */
export const PAST_DAYS = 30;
export const FUTURE_DAYS = 365;

export type ParsedEvent = { uid: string; title: string; location: string | null; start: Date; end: Date };
export type IcsReport = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  events: ParsedEvent[];
  counts: { seen: number; usable: number; outsideWindow: number; skipped: number };
  /** Storage keys of every lesson still in the file (usable, skipped or outside the window; not cancelled). */
  presentUids: string[];
};

const clean = (s: string, max: number) => s.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The key a lesson is stored under: a hash of the exact UID. Nothing is cut or normalised, so two different UIDs
 * can never share a row (cutting or removing whitespace could merge two lessons).
 */
export const storageUid = (uid: string) => "sha256:" + createHash("sha256").update(uid).digest("hex");
const unescapeText = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");

/** Offset in ms of a zone at a given instant (zone time minus UTC). */
function zoneOffset(zone: string, instant: number) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(instant))
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - instant;
}

/** Wall-clock time in `zone` to a UTC instant. Handles DST by checking the offset twice. */
export function zonedToUtc(zone: string, y: number, mo: number, d: number, h: number, mi: number, s: number) {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = wall - zoneOffset(zone, wall);
  return wall - zoneOffset(zone, first);
}

const DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/;

function parseDate(value: string, params: Record<string, string>): { date?: Date; problem?: string } {
  if (/^\d{8}$/.test(value)) return { problem: "all-day event" };
  const m = DATE_TIME.exec(value);
  if (!m) return { problem: `unreadable time "${value.slice(0, 20)}"` };
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 60) return { problem: `impossible time "${value}"` };
  // Date.UTC silently turns e.g. 31 February into 3 March; such a date is not a real lesson date.
  const calendarDate = new Date(Date.UTC(y, mo - 1, d));
  if (calendarDate.getUTCMonth() !== mo - 1 || calendarDate.getUTCDate() !== d) return { problem: `impossible date "${value}"` };
  if (m[7] === "Z") return { date: new Date(Date.UTC(y, mo - 1, d, h, mi, s)) };
  const zone = params.TZID ?? HOME_ZONE;
  if (zone !== HOME_ZONE && zone !== "UTC") return { problem: `time zone ${zone} is not supported` };
  if (zone === "UTC") return { date: new Date(Date.UTC(y, mo - 1, d, h, mi, s)) };
  return { date: new Date(zonedToUtc(HOME_ZONE, y, mo, d, h, mi, s)) };
}

/** Splits "NAME;PARAM=V:value" into name, params and value. */
function splitLine(line: string) {
  const colon = line.indexOf(":");
  if (colon < 0) return null;
  const [name, ...rest] = line.slice(0, colon).split(";");
  const params = Object.fromEntries(rest.map((p) => p.split("=") as [string, string]).map(([k, v]) => [k.toUpperCase(), v ?? ""]));
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

export function parseIcs(text: string, now = new Date()): IcsReport {
  const report: IcsReport = { ok: false, errors: [], warnings: [], events: [], counts: { seen: 0, usable: 0, outsideWindow: 0, skipped: 0 }, presentUids: [] };
  if (text.length > MAX_ICS_CHARS) {
    report.errors.push("The file is too large.");
    return report;
  }
  const unfolded = text.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (!lines.includes("BEGIN:VCALENDAR") || !lines.includes("END:VCALENDAR")) {
    report.errors.push("This is not an iCalendar file (BEGIN:VCALENDAR missing).");
    return report;
  }

  // collect VEVENT blocks
  const blocks: Array<Array<{ name: string; params: Record<string, string>; value: string }>> = [];
  let current: typeof blocks[number] | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") current = [];
    else if (line === "END:VEVENT") {
      if (current) blocks.push(current);
      current = null;
    } else if (current) {
      const p = splitLine(line);
      if (p) current.push(p);
    }
  }
  report.counts.seen = blocks.length;
  if (blocks.length > MAX_EVENTS) {
    report.errors.push(`Too many entries (${blocks.length}, at most ${MAX_EVENTS}).`);
    return report;
  }

  const windowStart = now.getTime() - PAST_DAYS * 86_400_000;
  const windowEnd = now.getTime() + FUTURE_DAYS * 86_400_000;
  const seenUids = new Set<string>();
  let rrule = 0;
  let cancelled = 0;
  let allDay = 0;
  for (const block of blocks) {
    const get = (name: string) => block.find((p) => p.name === name);
    if (get("STATUS")?.value.toUpperCase() === "CANCELLED") {
      cancelled++;
      continue;
    }
    // Present in the file, even if skipped below: a skipped lesson must not be treated as removed.
    const presentUid = get("UID")?.value.trim();
    if (presentUid) report.presentUids.push(storageUid(presentUid));
    if (get("RRULE")) {
      rrule++;
      report.counts.skipped++;
      continue;
    }
    const uid = get("UID")?.value.trim();
    const startProp = get("DTSTART");
    const endProp = get("DTEND");
    if (!uid || !startProp || !endProp) {
      report.counts.skipped++;
      continue;
    }
    const start = parseDate(startProp.value, startProp.params);
    const end = parseDate(endProp.value, endProp.params);
    if (start.problem === "all-day event" || end.problem === "all-day event") {
      allDay++;
      report.counts.skipped++;
      continue;
    }
    if (!start.date || !end.date || end.date <= start.date) {
      report.counts.skipped++;
      continue;
    }
    if (seenUids.has(uid)) {
      report.warnings.push(`Duplicate entry ignored (${clean(uid, 40)}).`);
      report.counts.skipped++;
      continue;
    }
    seenUids.add(uid);
    if (end.date.getTime() < windowStart || start.date.getTime() > windowEnd) {
      report.counts.outsideWindow++;
      continue;
    }
    report.events.push({
      // Long UIDs are hashed, not cut: cutting could merge two different lessons into one row.
      uid: storageUid(uid),
      title: clean(unescapeText(get("SUMMARY")?.value ?? "Untitled"), 200) || "Untitled",
      location: clean(unescapeText(get("LOCATION")?.value ?? ""), 200) || null,
      start: start.date,
      end: end.date,
    });
    report.counts.usable++;
  }

  if (rrule) report.warnings.push(`${rrule} recurring entries were skipped (repeat rules are not supported; import single dates).`);
  if (allDay) report.warnings.push(`${allDay} all-day entries were skipped.`);
  if (cancelled) report.warnings.push(`${cancelled} cancelled entries were ignored.`);
  if (report.counts.usable === 0 && report.counts.outsideWindow === 0) report.errors.push("No usable entries found.");
  report.ok = report.errors.length === 0;
  return report;
}
