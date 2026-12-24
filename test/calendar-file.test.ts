import assert from "node:assert/strict";
import { test } from "node:test";
import { writeCalendar } from "../src/calendar/calendar-file.ts";
import { loadNigeriaSchedule } from "../src/schedule/load.ts";
import { planDoses } from "../src/schedule/plan.ts";

// All children in these tests are invented.
const schedule = loadNigeriaSchedule();
const BIRTH_DOSES = { "bcg": "2030-01-01", "opv-0": "2030-01-01", "hepb-0": "2030-01-01" };

function calendarFor(today: string, given: Record<string, string> = BIRTH_DOSES, childLabel = "Baby A"): string {
  const doses = Object.entries(given).map(([doseId, date]) => ({ doseId, date }));
  const plan = planDoses({ schedule, today, child: { birthDate: "2030-01-01", given: doses } });
  return writeCalendar({ plan, today, calendarId: "test-1", childLabel, generatedAt: new Date("2030-01-05T08:09:10.123Z") });
}

const unfold = (file: string): string => file.replaceAll("\r\n ", "");

function eventWith(file: string, uid: string): string {
  const event = unfold(file).split("BEGIN:VEVENT").find((part) => part.includes(`UID:test-1-${uid}@cradlepath\r\n`));
  assert.ok(event, `no event for ${uid}`);
  return event;
}

test("the doses of one day are one whole-day event with a reminder on the day before", () => {
  const event = eventWith(calendarFor("2030-01-05"), "penta-1");
  assert.match(event, /DTSTART;VALUE=DATE:20300212\r\nDTEND;VALUE=DATE:20300213\r\n/);
  assert.match(event, /SUMMARY:Vaccines due: Baby A\r\n/);
  assert.match(event, /DTSTAMP:20300105T080910Z\r\n/);
  assert.match(event, /TRIGGER:-PT15H/);
  for (const vaccine of ["Pentavalent 1", "Pneumococcal 1", "Oral polio 1", "Rotavirus 1", "Injected polio 1"]) assert.ok(event.includes(vaccine), vaccine);
});

test("a dose given late moves the next event and keeps its identity", () => {
  const before = eventWith(calendarFor("2030-01-05"), "penta-2");
  const after = eventWith(calendarFor("2030-05-10", {
    ...BIRTH_DOSES, "penta-1": "2030-05-01", "pcv-1": "2030-05-01", "opv-1": "2030-05-01", "rota-1": "2030-05-01", "ipv-1": "2030-05-01",
  }), "penta-2");
  assert.match(before, /DTSTART;VALUE=DATE:20300312/);
  assert.match(after, /DTSTART;VALUE=DATE:20300529/);
});

test("a late dose is an event today and not on the past day", () => {
  const event = eventWith(calendarFor("2030-03-01"), "penta-1");
  assert.match(event, /DTSTART;VALUE=DATE:20300301/);
  assert.match(event, /SUMMARY:Vaccines late: Baby A/);
});

test("a given dose stays in the calendar without a reminder", () => {
  const event = eventWith(calendarFor("2030-01-05"), "bcg");
  assert.match(event, /SUMMARY:Vaccines given: Baby A/);
  assert.doesNotMatch(event, /VALARM/);
});

test("a dose with no date is a question in the next visit only", () => {
  // Rota 1 is not on the card, but Rota 2 is.
  const file = unfold(calendarFor("2030-04-01", { ...BIRTH_DOSES, "rota-2": "2030-03-20" }));
  assert.equal(file.split("Ask the health worker about:").length - 1, 1);
  assert.match(eventWith(file, "penta-1"), /Ask the health worker about:\\n- Rotavirus 1/);
});

test("each open visit tells that the dates are not confirmed", () => {
  assert.match(eventWith(calendarFor("2030-01-05"), "penta-1"), /not confirmed by an official source.*not medical advice/);
});

test("each event has its own identity", () => {
  const uids = calendarFor("2030-03-01").match(/UID:.*/g) ?? [];
  assert.ok(uids.length > 3);
  assert.equal(new Set(uids).size, uids.length);
});

test("a name cannot add lines to the file", () => {
  const file = unfold(calendarFor("2030-01-05", BIRTH_DOSES, "A; B, C\\D\r\nBEGIN:VEVENT\rX\u0000"));
  assert.ok(file.includes("A\\; B\\, C\\\\D\\nBEGIN:VEVENT\\nX "));
  assert.equal(file.match(/^BEGIN:VEVENT\r$/gm)?.length, file.match(/^END:VEVENT\r$/gm)?.length);
});

test("no line has more than 75 bytes and no letter is cut", () => {
  const label = "Ọmọlará 👶🏾 ".repeat(12).trim();
  const file = calendarFor("2030-01-05", BIRTH_DOSES, label);
  for (const line of file.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(file.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!Buffer.from(file).toString().includes("\uFFFD"));
  assert.ok(unfold(file).includes(`SUMMARY:Vaccines due: ${label}\r\n`));
});

test("a wrong input is refused", () => {
  const plan = planDoses({ schedule, today: "2030-01-05", child: { birthDate: "2030-01-01", given: [] } });
  const input = { plan, today: "2030-01-05", calendarId: "test-1", childLabel: "Baby A", generatedAt: new Date(0) };
  assert.throws(() => writeCalendar({ ...input, calendarId: "a b\r\n" }), /calendarId/);
  assert.throws(() => writeCalendar({ ...input, childLabel: " " }), /childLabel/);
  assert.throws(() => writeCalendar({ ...input, today: "5 Jan" }), /today/);
});
