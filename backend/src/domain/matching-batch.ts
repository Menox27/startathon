import { PrismaClient } from "@prisma/client";
import { INTERESTS } from "../core/personas.js";
import { ageFromBirthYear, eventWeights, minAgeFromBirthYear, type MatchProfile, reasonText, scorePair } from "./matching.js";

const LABELS = Object.fromEntries(INTERESTS.map((i) => [i, i.charAt(0) + i.slice(1).toLowerCase()]));
const LANGUAGE_NAMES: Record<string, string> = { de: "German", en: "English", fr: "French", es: "Spanish", it: "Italian", pl: "Polish", tr: "Turkish", ru: "Russian", zh: "Chinese", ar: "Arabic" };

/**
 * Nightly batch: recomputes all suggestions among students who opted in. Stores both directions, so a suggestion
 * can be read per person. Quadratic in the number of opted-in students; fine up to ~10,000 (see concept).
 */
export async function computeMatchSuggestions(prisma: PrismaClient, now = new Date()) {
  const users = await prisma.user.findMany({
    where: { role: "STUDENT", matchingOptIn: true, onboardedAt: { not: null }, birthYear: { not: null } },
    select: { id: true, fullName: true, birthYear: true, interests: true, languages: true },
  });
  // Under 18 never matches: the opt-in is already forced off there, this keeps the batch safe on its own.
  const eligible = users.filter((u) => minAgeFromBirthYear(u.birthYear!, now) >= 18);
  const ids = eligible.map((u) => u.id);

  // Non-sensitive, approved events only.
  const attendance = await prisma.eventAttendee.findMany({
    where: { userId: { in: ids }, event: { sensitive: false, status: "APPROVED" } },
    select: { userId: true, eventId: true, event: { select: { title: true } } },
  });
  const attended = new Map<string, string[]>();
  const df = new Map<string, number>();
  const titles = new Map<string, string>();
  for (const a of attendance) {
    attended.set(a.userId, [...(attended.get(a.userId) ?? []), a.eventId]);
    df.set(a.eventId, (df.get(a.eventId) ?? 0) + 1);
    titles.set(a.eventId, a.event.title);
  }
  const weights = eventWeights(df, ids.length);

  const profiles = new Map<string, MatchProfile>(
    eligible.map((u) => [
      u.id,
      {
        interests: u.interests,
        languages: (u.languages as { code: string }[]).map((l) => l.code),
        age: ageFromBirthYear(u.birthYear!, now),
        events: attended.get(u.id) ?? [],
      },
    ]),
  );

  const rows: { ownerId: string; otherId: string; score: number; reason: string; computedAt: Date }[] = [];
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const a = eligible[i];
      const b = eligible[j];
      const pair = scorePair(profiles.get(a.id)!, profiles.get(b.id)!, weights);
      if (!pair) continue;
      const labels = {
        interest: (k: string) => LABELS[k] ?? k,
        language: (k: string) => LANGUAGE_NAMES[k] ?? k,
        event: (id: string) => titles.get(id) ?? "an event",
      };
      const reason = reasonText(pair, labels);
      const score = Math.round(pair.score * 1000) / 1000;
      rows.push({ ownerId: a.id, otherId: b.id, score, reason, computedAt: now });
      rows.push({ ownerId: b.id, otherId: a.id, score, reason, computedAt: now });
    }
  }

  // Keep dismissals across runs: remember which pairs the owner hid, then restore them on the new rows.
  const previous = await prisma.matchSuggestion.findMany({
    where: { ownerId: { in: ids }, dismissedAt: { not: null } },
    select: { ownerId: true, otherId: true, dismissedAt: true },
  });
  const dismissed = new Map(previous.map((p) => [`${p.ownerId}:${p.otherId}`, p.dismissedAt]));
  await prisma.$transaction([
    prisma.matchSuggestion.deleteMany({ where: { ownerId: { in: ids } } }),
    prisma.matchSuggestion.createMany({
      data: rows.map((r) => ({ ...r, dismissedAt: dismissed.get(`${r.ownerId}:${r.otherId}`) ?? null })),
    }),
  ]);
  return { eligible: eligible.length, pairs: rows.length / 2 };
}
