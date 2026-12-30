// Pure score checks. Expected values are worked out by hand from the formula in the concept (see comments).
import assert from "node:assert/strict";
import { test } from "node:test";
import { eventSimilarity, eventWeights, jaccard, reasonText, scorePair } from "../src/domain/matching.js";

const approx = (actual: number, expected: number, eps = 0.0005) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected} ± ${eps}, got ${actual}`);

test("Jaccard: |A∩B| / |A∪B|, and 0 for two empty sets", () => {
  // {TECH, SPORTS} vs {TECH, MUSIC, GAMING}: 1 shared of 4 distinct → 0.25
  approx(jaccard(["TECH", "SPORTS"], ["TECH", "MUSIC", "GAMING"]), 0.25, 1e-12);
  assert.equal(jaccard([], []), 0);
});

test("IDF: an event with few attendees weighs more; weighted Jaccard over shared events", () => {
  // N = 100. e1 has 2 attendees: ln(1 + 100/2) = ln 51 = 3.9318. e2 has 10: ln(1 + 100/10) = ln 11 = 2.3979.
  const w = eventWeights(new Map([["e1", 2], ["e2", 10]]), 100);
  approx(w.get("e1")!, 3.9318, 0.0001);
  approx(w.get("e2")!, 2.3979, 0.0001);
  // A attended e1 and e2, B only e1: 3.9318 / (3.9318 + 2.3979) = 0.6211
  approx(eventSimilarity(["e1", "e2"], ["e1"], w), 0.6211);
  assert.equal(eventSimilarity([], [], w), 0);
});

test("full score with every term, computed by hand", () => {
  // Interests J = 0.25 → 0.45 · 0.25 = 0.1125
  // Events E = 0.6211 → 0.30 · 0.6211 = 0.18633
  // Languages {de,en} vs {de}: J = 1/2 → 0.15 · 0.5 = 0.075
  // Age 20 vs 23: 1 − 3/10 = 0.7 → 0.10 · 0.7 = 0.07
  // Total 0.44384
  const w = eventWeights(new Map([["e1", 2], ["e2", 10]]), 100);
  const pair = scorePair(
    { interests: ["TECH", "SPORTS"], languages: ["de", "en"], age: 20, events: ["e1", "e2"] },
    { interests: ["TECH", "MUSIC", "GAMING"], languages: ["de"], age: 23, events: ["e1"] },
    w,
  );
  assert.ok(pair);
  approx(pair.score, 0.4438);
  assert.deepEqual(pair.sharedInterests, ["TECH"]);
  assert.deepEqual(pair.sharedLanguages, ["de"]);
  assert.deepEqual(pair.sharedEvents, ["e1"]);
});

test("hard filter: no shared language means no suggestion, however similar the rest is", () => {
  const same = { interests: ["TECH", "GAMING", "MUSIC"], age: 21, events: ["e1"] };
  assert.equal(scorePair({ ...same, languages: ["de"] }, { ...same, languages: ["fr"] }, new Map([["e1", 1]])), null);
});

test("age term is 0 from a 10-year gap, and the threshold of 0.2 is applied", () => {
  // Identical interests (1.0 → 0.45) and languages (1.0 → 0.15), no events: 0.60. Age 20 vs 31: term 0.
  const base = { interests: ["TECH"], languages: ["de"], events: [] as string[] };
  const far = scorePair({ ...base, age: 20 }, { ...base, age: 31 }, new Map());
  approx(far!.score, 0.6, 1e-9);
  // Disjoint interests, no events, languages {de,en,fr} vs {de}: 0.15 · 1/3 = 0.05; same age: 0.10 → 0.15 < 0.2
  assert.equal(
    scorePair({ interests: ["TECH"], languages: ["de", "en", "fr"], age: 20, events: [] }, { interests: ["ART"], languages: ["de"], age: 20, events: [] }, new Map()),
    null,
  );
});

test("reason text names the shared things in plain words", () => {
  const text = reasonText(
    { score: 0.5, sharedInterests: ["TECH", "GAMING"], sharedLanguages: ["de"], sharedEvents: ["e1"] },
    { interest: (k) => k.charAt(0) + k.slice(1).toLowerCase(), language: () => "German", event: () => "Formula Student Open Lab" },
  );
  assert.equal(text, "2 shared interests (Tech, Gaming) · both attended Formula Student Open Lab · speak German");
});
