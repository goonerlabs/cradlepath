import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, addDuration, daysBetween, latest, parseCalendarDate } from "../src/schedule/calendar-date.ts";

test("a month end stays in the target month", () => {
  assert.equal(addDuration("2029-08-31", { months: 6 }), "2030-02-28");
  assert.equal(addDuration("2027-08-31", { months: 6 }), "2028-02-29");
  assert.equal(addDuration("2028-02-29", { months: 12 }), "2029-02-28");
  assert.equal(addDuration("2030-10-31", { months: 15 }), "2032-01-31");
});

test("weeks and days cross a month, a year and a leap day", () => {
  assert.equal(addDuration("2027-12-25", { weeks: 6 }), "2028-02-05");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(daysBetween("2028-02-28", "2028-03-01"), 2);
  assert.equal(latest("2030-01-02", "2030-01-01", "2030-01-03"), "2030-01-03");
});

test("text that is not a real date is refused", () => {
  for (const value of ["2030-02-30", "2030-13-01", "30-01-2030", "2030-1-1", "", "2030-01-01T00:00:00Z"]) {
    assert.throws(() => parseCalendarDate(value, "birthDate"), /birthDate must be a real date/);
  }
});
