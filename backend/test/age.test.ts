// Age from a birth year alone: the birthday is unknown, so a student is only counted as 18 once the year is over.
import assert from "node:assert/strict";
import { test } from "node:test";
import { minAgeFromBirthYear } from "../src/domain/matching.js";

test("a student born 18 years ago is not yet 18 for eligibility (birthday may still be ahead)", () => {
  const now = new Date(2026, 11, 9);
  assert.equal(minAgeFromBirthYear(2008, now), 17);
  assert.equal(minAgeFromBirthYear(2007, now), 18);
});
