import assert from "node:assert/strict";
import { test } from "node:test";
import { clinicDay } from "../src/web/today.ts";

test("the day changes at midnight in Nigeria, which is 23:00 UTC", () => {
  assert.equal(clinicDay(new Date("2030-02-28T22:59:59Z")), "2030-02-28");
  assert.equal(clinicDay(new Date("2030-02-28T23:00:00Z")), "2030-03-01");
});
