import assert from "node:assert/strict";
import { test } from "node:test";
import { assertValidSchedule, loadNigeriaSchedule } from "../src/schedule/load.ts";
import type { Schedule } from "../src/schedule/types.ts";

function broken(change: (schedule: Schedule) => void): Schedule {
  const schedule = structuredClone(loadNigeriaSchedule());
  change(schedule);
  return schedule;
}

test("the Nigerian schedule has the doses of the source at the ages of the source", () => {
  const byAge: Record<string, string[]> = {};
  for (const dose of loadNigeriaSchedule().series.flatMap((series) => series.doses)) {
    (byAge[JSON.stringify(dose.age)] ??= []).push(dose.id);
  }
  assert.deepEqual(byAge, {
    '{"days":0}': ["bcg", "hepb-0", "opv-0"],
    '{"weeks":6}': ["penta-1", "pcv-1", "opv-1", "rota-1", "ipv-1"],
    '{"weeks":10}': ["penta-2", "pcv-2", "opv-2", "rota-2"],
    '{"weeks":14}': ["penta-3", "pcv-3", "opv-3", "rota-3", "ipv-2"],
    '{"months":5}': ["malaria-1"],
    '{"months":6}': ["malaria-2"],
    '{"months":7}': ["malaria-3"],
    '{"months":15}': ["malaria-4", "measles-2"],
    '{"months":9}': ["measles-1", "yellow-fever", "meningitis"],
    '{"months":108}': ["hpv"],
  });
});

test("a mistake in the data stops the load and names the dose", () => {
  const cases: [(schedule: Schedule) => void, RegExp][] = [
    [(s) => { s.series[0]!.doses[0]!.ageSource = "a-blog"; }, /bcg: unknown source "a-blog"/],
    [(s) => { s.series[0]!.doses = []; }, /bcg: no doses/],
    [(s) => { s.series[1]!.doses[0]!.id = "bcg"; }, /bcg: used two times/],
    [(s) => { delete s.series[3]!.doses[1]!.minGap; }, /penta-2: no smallest gap/],
    [(s) => { s.spacing[0]!.series.push("mumps"); }, /spacing: unknown series "mumps"/],
  ];
  for (const [change, message] of cases) assert.throws(() => assertValidSchedule(broken(change)), message);
});
