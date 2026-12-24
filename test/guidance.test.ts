import assert from "node:assert/strict";
import { test } from "node:test";
import { ageInMonths, showAge } from "../public/app/dates.js";
import { AGE_TIPS, questionsFor, tipsForAge } from "../public/app/guidance.js";
import type { DoseToAsk } from "../public/app/guidance.js";

const dose = (change: Partial<DoseToAsk>): DoseToAsk => ({ label: "Penta 1", status: "upcoming", checks: [], ...change });

test("a month counts only when it is full, also for a child born at the end of a month", () => {
  assert.equal(ageInMonths("2030-01-15", "2030-03-14"), 1);
  assert.equal(ageInMonths("2030-01-15", "2030-03-15"), 2);
  assert.equal(ageInMonths("2029-12-31", "2030-02-28"), 1);
  assert.equal(ageInMonths("2029-12-31", "2030-03-01"), 2);
  assert.equal(showAge("2030-01-15", "2030-09-14"), "7 months old");
});

test("a child gets the tips of the last age that they reached, and none before 2 months or from 6 months", () => {
  const titles = [0, 1, 2, 3, 4, 5, 6, 30].map((months) => tipsForAge(months)?.title);
  assert.deepEqual(titles, [undefined, undefined, "At 2 months", "At 2 months", "At 4 months", "At 4 months", undefined, undefined]);
});

test("each set of tips names an official page and the day that we read it", () => {
  for (const { source } of AGE_TIPS) {
    assert.match(source.url, /^https:\/\/www\.unicef\.org\//);
    assert.match(source.readOn, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test("the questions start with what this card needs", () => {
  const usual = questionsFor([dose({}), dose({ status: "given" })]);
  assert.equal(usual.length, 3);
  const questions = questionsFor([
    dose({ label: "BCG", status: "given", checks: ["Given 2 days before the usual first date."] }),
    dose({ label: "Rota 1", status: "ask-clinic", checks: ["Ask the health worker."] }),
    dose({ label: "Rota 2", status: "ask-clinic", checks: ["Ask the health worker."] }),
    dose({ status: "late" }),
  ]);
  assert.deepEqual(questions.slice(0, 3), [
    "BCG: Given 2 days before the usual first date.",
    "Does my child need these: Rota 1, Rota 2?",
    "Some vaccines are late. Do the next dates change?",
  ]);
  assert.deepEqual(questions.slice(3), usual);
});
