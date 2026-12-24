import assert from "node:assert/strict";
import { test } from "node:test";
import { clinicDay, clinicHour } from "../src/schedule/clinic-time.ts";

test("the day changes at midnight in Nigeria, which is 23:00 UTC", () => {
  assert.equal(clinicDay(new Date("2030-02-28T22:59:59Z")), "2030-02-28");
  assert.equal(clinicDay(new Date("2030-02-28T23:00:00Z")), "2030-03-01");
});

test("the hour is the hour in Nigeria, and midnight is 0", () => {
  assert.deepEqual(["2030-03-01T05:59:59Z", "2030-03-01T06:00:00Z", "2030-03-01T23:10:00Z"].map((time) => clinicHour(new Date(time))), [6, 7, 0]);
});
