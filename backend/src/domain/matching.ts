/**
 * Matching score from the MVP concept (Dec 2026). Pure functions, no database, so they can be checked by hand:
 *
 *   Score(A,B) = 0.45 · J_interests + 0.30 · E_events + 0.15 · J_languages + 0.10 · max(0, 1 − |ΔAge| / 10)
 *
 * J = Jaccard similarity of the sets. E = weighted Jaccard over the events both attended, rare events weigh more (IDF).
 * Hard filters: at least one shared language, and a score of at least MIN_SCORE.
 */

export const WEIGHTS = { interests: 0.45, events: 0.3, languages: 0.15, age: 0.1 } as const;
/** Our own threshold (not from the concept): below this a pair is too weak to suggest. */
export const MIN_SCORE = 0.2;
export const AGE_SPAN = 10;

export type MatchProfile = {
  interests: string[];
  languages: string[]; // ISO codes, levels ignored
  age: number;
  events: string[]; // ids of non-sensitive approved events the person attended
};

/** Jaccard similarity; two empty sets count as 0 (no evidence of similarity). */
export function jaccard<T>(a: Iterable<T>, b: Iterable<T>): number {
  const A = new Set(a);
  const B = new Set(b);
  const union = new Set([...A, ...B]).size;
  if (union === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / union;
}

/** Inverse document frequency: an event attended by few people weighs more. `total` is the number of people counted. */
export function eventWeights(attendance: Map<string, number>, total: number): Map<string, number> {
  return new Map([...attendance].map(([id, df]) => [id, Math.log(1 + total / df)]));
}

/** Weighted Jaccard over attended events, weights from `eventWeights`. */
export function eventSimilarity(a: string[], b: string[], weights: Map<string, number>): number {
  const A = new Set(a);
  const B = new Set(b);
  const w = (id: string) => weights.get(id) ?? 0;
  let inter = 0;
  let union = 0;
  for (const id of new Set([...A, ...B])) {
    const x = w(id);
    union += x;
    if (A.has(id) && B.has(id)) inter += x;
  }
  return union === 0 ? 0 : inter / union;
}

export type ScoredPair = { score: number; sharedInterests: string[]; sharedLanguages: string[]; sharedEvents: string[] };

/** Returns null when the pair fails a hard filter (no shared language) or is below MIN_SCORE. */
export function scorePair(a: MatchProfile, b: MatchProfile, weights: Map<string, number>): ScoredPair | null {
  const sharedLanguages = a.languages.filter((l) => b.languages.includes(l));
  if (sharedLanguages.length === 0) return null;
  const sharedInterests = a.interests.filter((i) => b.interests.includes(i));
  const sharedEvents = a.events.filter((e) => b.events.includes(e));
  const ageTerm = Math.max(0, 1 - Math.abs(a.age - b.age) / AGE_SPAN);
  const score =
    WEIGHTS.interests * jaccard(a.interests, b.interests) +
    WEIGHTS.events * eventSimilarity(a.events, b.events, weights) +
    WEIGHTS.languages * jaccard(a.languages, b.languages) +
    WEIGHTS.age * ageTerm;
  if (score < MIN_SCORE) return null;
  return { score, sharedInterests, sharedLanguages, sharedEvents };
}

/** Human-readable reason, shown next to every suggestion. Names are passed in so the text stays readable. */
export function reasonText(p: ScoredPair, labels: { interest: (k: string) => string; language: (k: string) => string; event: (id: string) => string }) {
  const parts: string[] = [];
  if (p.sharedInterests.length) parts.push(`${p.sharedInterests.length} shared interest${p.sharedInterests.length > 1 ? "s" : ""} (${p.sharedInterests.map(labels.interest).join(", ")})`);
  if (p.sharedEvents.length) parts.push(`both attended ${p.sharedEvents.slice(0, 2).map(labels.event).join(" and ")}`);
  parts.push(`speak ${p.sharedLanguages.map(labels.language).join(", ")}`);
  return parts.join(" · ");
}

/** Age in whole years from a birth year. */
export const ageFromBirthYear = (birthYear: number, now = new Date()) => now.getFullYear() - birthYear;
/**
 * Lowest age a birth year can mean. Only the year is stored, so the birthday is unknown:
 * the year counts only after it is over. Use this for every eligibility check (18+, 16+).
 */
export const minAgeFromBirthYear = (birthYear: number, now = new Date()) => now.getFullYear() - birthYear - 1;
