import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadNigeriaSchedule } from "../src/schedule/load.ts";
import { planDoses } from "../src/schedule/plan.ts";
import type { Child, Plan, PlannedDose, Schedule } from "../src/schedule/types.ts";

// All children in these tests are invented.
const schedule = loadNigeriaSchedule();
const BORN = "2030-01-01";

function planFor(today: string, given: Record<string, string> = {}, child: Partial<Child> = {}, rules: Schedule = schedule): Plan {
  const doses = Object.entries(given).map(([doseId, date]) => ({ doseId, date }));
  return planDoses({ schedule: rules, today, child: { birthDate: BORN, given: doses, ...child } });
}

function dose(plan: Plan, id: string): PlannedDose {
  const found = plan.doses.find((candidate) => candidate.doseId === id);
  assert.ok(found, `${id} is not in the plan`);
  return found;
}

function brief(plan: Plan, id: string): string {
  const { status, date } = dose(plan, id);
  return date ? `${status} ${date}` : status;
}

describe("dates and statuses", () => {
  test("a newborn has the birth doses due today and the next doses at 6 weeks", () => {
    const plan = planFor(BORN);
    assert.equal(brief(plan, "bcg"), "due 2030-01-01");
    assert.equal(brief(plan, "penta-1"), "upcoming 2030-02-12");
    assert.deepEqual(plan.nextVisit, { date: BORN, doseIds: ["bcg", "hepb-0", "opv-0"] });
  });

  test("a dose is due for 7 days and late from day 8", () => {
    assert.equal(brief(planFor("2030-02-11"), "penta-1"), "upcoming 2030-02-12");
    assert.equal(brief(planFor("2030-02-12"), "penta-1"), "due 2030-02-12");
    assert.equal(brief(planFor("2030-02-19"), "penta-1"), "due 2030-02-12");
    assert.equal(brief(planFor("2030-02-20"), "penta-1"), "late 2030-02-12");
  });

  test("a dose given late moves the next doses, and no dose is repeated", () => {
    const plan = planFor("2030-05-10", { "penta-1": "2030-05-01" });
    assert.equal(brief(plan, "penta-1"), "given 2030-05-01");
    assert.equal(brief(plan, "penta-2"), "upcoming 2030-05-29");
    assert.equal(brief(plan, "penta-3"), "upcoming 2030-06-26");
    assert.match(dose(plan, "penta-2").reason, /at least 4 weeks after the dose before it/);
  });

  test("a dose given early does not bring the next dose before its age", () => {
    assert.equal(brief(planFor("2030-02-15", { "penta-1": "2030-02-10" }), "penta-2"), "upcoming 2030-03-12");
  });

  test("while a dose is late, the dose after it counts from today", () => {
    const plan = planFor("2030-06-01");
    assert.equal(brief(plan, "penta-1"), "late 2030-02-12");
    assert.equal(brief(plan, "penta-2"), "upcoming 2030-06-29");
  });

  test("injected polio keeps 8 weeks between its doses", () => {
    assert.equal(brief(planFor("2030-05-10", { "ipv-1": "2030-05-01" }), "ipv-2"), "upcoming 2030-06-26");
  });

  test("the next visit has each dose of the same day, and late doses count as today", () => {
    const plan = planFor("2030-10-20", { bcg: BORN, "hepb-0": BORN, "opv-0": BORN });
    assert.equal(plan.nextVisit?.date, "2030-10-20");
    assert.ok(plan.nextVisit?.doseIds.includes("measles-1") && plan.nextVisit.doseIds.includes("penta-1"));
    assert.ok(!plan.nextVisit?.doseIds.includes("penta-2"));
  });
});

describe("the app gives no date and says: ask the health worker", () => {
  test("birth doses after their time", () => {
    assert.equal(brief(planFor("2030-01-03"), "hepb-0"), "ask-clinic");
    assert.equal(brief(planFor("2030-01-14"), "opv-0"), "late 2030-01-01");
    assert.equal(brief(planFor("2030-01-15"), "opv-0"), "ask-clinic");
    assert.equal(brief(planFor("2030-12-01"), "bcg"), "late 2030-01-01");
    assert.equal(brief(planFor("2030-12-02"), "bcg"), "ask-clinic");
  });

  test("a series that starts after 12 months, but not one that started before", () => {
    const plan = planFor("2031-01-02", { "pcv-1": "2030-02-12" });
    assert.equal(brief(plan, "penta-1"), "ask-clinic");
    assert.equal(brief(plan, "penta-2"), "ask-clinic");
    assert.match(dose(plan, "penta-1").reason, /12 months can need another number of doses/);
    assert.equal(brief(plan, "pcv-2"), "late 2030-03-12");
  });

  test("rotavirus after 24 months", () => {
    assert.equal(brief(planFor("2032-01-01", { "rota-1": "2030-02-12" }), "rota-2"), "late 2030-03-12");
    const plan = planFor("2032-01-02", { "rota-1": "2030-02-12" });
    assert.equal(brief(plan, "rota-2"), "ask-clinic");
    assert.equal(brief(plan, "rota-3"), "ask-clinic");
  });

  test("a missing dose with a later dose on the card", () => {
    const plan = planFor("2030-04-20", { "penta-1": "2030-02-12", "penta-3": "2030-04-09" });
    assert.equal(brief(plan, "penta-2"), "ask-clinic");
    assert.match(dose(plan, "penta-2").reason, /A later dose is on the card/);
    assert.equal(brief(plan, "penta-3"), "given 2030-04-09");
  });

  test("a plan with nothing left has no next visit", () => {
    const only = { ...schedule, spacing: [], series: schedule.series.filter((series) => series.id === "bcg") };
    assert.equal(planFor("2030-02-01", { bcg: BORN }, {}, only).nextVisit, undefined);
    assert.equal(planFor("2031-06-01", {}, {}, only).nextVisit, undefined);
  });
});

describe("live vaccines: the same day or 4 weeks apart", () => {
  test("an open live vaccine waits 4 weeks after another one", () => {
    const plan = planFor("2030-10-10", { "measles-1": "2030-10-01" });
    assert.equal(brief(plan, "yellow-fever"), "upcoming 2030-10-29");
    assert.match(dose(plan, "yellow-fever").reason, /4 weeks after another live vaccine/);
    assert.equal(brief(plan, "meningitis"), "late 2030-10-01");
  });

  test("the same day, and 4 weeks later, are both good", () => {
    assert.equal(brief(planFor("2030-10-01", { "measles-1": "2030-10-01" }), "yellow-fever"), "due 2030-10-01");
    assert.equal(brief(planFor("2030-10-29", { "measles-1": "2030-10-01" }), "yellow-fever"), "late 2030-10-01");
  });

  test("two given live vaccines that are too close are flagged, and stay given", () => {
    const close = dose(planFor("2030-12-01", { "measles-1": "2030-10-01", "yellow-fever": "2030-10-15" }), "yellow-fever");
    assert.equal(close.status, "given");
    assert.match(close.checks.join(), /less than 4 weeks from Measles 1/);
  });
});

describe("the card wins", () => {
  test("a dose given too early stays given and gets a check", () => {
    const plan = planFor("2030-04-01", { "penta-1": "2030-02-11", "penta-2": "2030-03-10" });
    assert.match(dose(plan, "penta-1").checks.join(), /Given 1 day before the usual first date/);
    assert.match(dose(plan, "penta-2").checks.join(), /Given 1 day before the usual first date/);
    assert.equal(dose(plan, "penta-2").status, "given");
  });

  test("a dose on time has no check", () => {
    assert.deepEqual(dose(planFor("2030-04-01", { "penta-1": "2030-02-12" }), "penta-1").checks, []);
  });

  test("impossible data is refused, not repaired", () => {
    assert.throws(() => planFor("2030-02-01", { bcg: "2029-12-31" }), /bcg is before the birth date/);
    assert.throws(() => planFor("2030-02-01", { bcg: "2030-02-02" }), /bcg is in the future/);
    assert.throws(() => planFor("2030-02-01", { mumps: BORN }), /Unknown dose "mumps"/);
    assert.throws(() => planFor("2029-12-31"), /birthDate is in the future/);
    assert.throws(() => planFor("2030-02-01", {}, { regionalSeries: ["cholera"] }), /Unknown series "cholera"/);
    const twice = [{ doseId: "bcg", date: BORN }, { doseId: "bcg", date: BORN }];
    assert.throws(() => planFor("2030-02-01", {}, { given: twice }), /bcg is recorded two times/);
  });
});

describe("who gets which series", () => {
  const ids = (plan: Plan) => new Set(plan.doses.map((planned) => planned.seriesId));

  test("malaria shows only when the clinic gives it, or when it is on the card", () => {
    assert.ok(!ids(planFor(BORN)).has("malaria"));
    assert.ok(ids(planFor(BORN, {}, { regionalSeries: ["malaria"] })).has("malaria"));
    assert.ok(ids(planFor("2030-07-01", { "malaria-1": "2030-06-01" })).has("malaria"));
  });

  test("malaria 4 is planned 6 months after a late malaria 3, but 4 weeks is not flagged", () => {
    const three = { "malaria-1": "2030-06-01", "malaria-2": "2030-07-01", "malaria-3": "2031-01-10" };
    const open = dose(planFor("2031-02-01", three), "malaria-4");
    assert.equal(open.date, "2031-07-10");
    assert.match(open.reason, /usually 6 months/);
    assert.deepEqual(dose(planFor("2031-05-01", { ...three, "malaria-4": "2031-04-01" }), "malaria-4").checks, []);
  });

  test("HPV shows for a girl and when the sex is not given, not for a boy", () => {
    assert.ok(ids(planFor(BORN, {}, { sex: "girl" })).has("hpv"));
    assert.ok(ids(planFor(BORN)).has("hpv"));
    assert.ok(!ids(planFor(BORN, {}, { sex: "boy" })).has("hpv"));
    assert.match(dose(planFor(BORN), "hpv").reason, /at 9 years/);
  });
});

test("a rule from a draft source is never confirmed; an official source confirms it", () => {
  assert.ok(planFor(BORN).doses.every((planned) => !planned.confirmed));
  const official = structuredClone(schedule);
  for (const source of Object.values(official.sources)) source.official = true;
  assert.ok(planFor(BORN, {}, {}, official).doses.every((planned) => planned.confirmed));
});

test("for each birthday in four years: no date before its age, and doses stay in order", () => {
  const start = Date.UTC(2027, 0, 1);
  for (let day = 0; day < 1461; day++) {
    const birthDate = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
    const { doses } = planDoses({ schedule, today: birthDate, child: { birthDate, given: [], regionalSeries: ["malaria"] } });
    assert.equal(doses.length, 26);
    doses.forEach((planned, index) => {
      const before = doses[index - 1];
      assert.ok(planned.date && planned.date >= birthDate);
      if (before?.seriesId === planned.seriesId) assert.ok(before.date! < planned.date);
    });
  }
});
