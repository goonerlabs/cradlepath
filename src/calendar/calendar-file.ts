import { addDays, latest, parseCalendarDate } from "../schedule/calendar-date.ts";
import type { CalendarDate } from "../schedule/calendar-date.ts";
import type { Plan, PlannedDose } from "../schedule/types.ts";

interface CalendarInput {
  plan: Plan;
  /** The day for which the plan was made. */
  today: CalendarDate;
  /** Random and constant for one child. It goes to the calendar company, so it must tell nothing about the child. */
  calendarId: string;
  /** What the parent wants to see in the title. A phone can show it on a locked screen. */
  childLabel: string;
  generatedAt: Date;
}

interface Visit {
  date: CalendarDate;
  given: boolean;
  doses: PlannedDose[];
}

const MAX_LINE_BYTES = 75;
/** An event for a whole day starts at midnight, so 15 hours before it is 09:00 on the day before. */
const REMINDER_BEFORE_START = "-PT15H";
const REFRESH = "PT12H";

/** Writes the plan as an iCalendar file (RFC 5545), with one whole-day event for each visit to the clinic. */
export function writeCalendar(input: CalendarInput): string {
  parseCalendarDate(input.today, "today");
  if (!/^[A-Za-z0-9-]+$/.test(input.calendarId)) throw new RangeError("calendarId can have only letters, digits and hyphens");
  if (input.childLabel.trim() === "") throw new RangeError("childLabel is empty");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CradlePath//Vaccination plan//EN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(`Vaccines: ${input.childLabel}`)}`,
    `REFRESH-INTERVAL;VALUE=DURATION:${REFRESH}`,
    `X-PUBLISHED-TTL:${REFRESH}`,
    ...groupByVisit(input.plan, input.today).flatMap((visit) => writeEvent(visit, input)),
    "END:VCALENDAR",
  ];
  return lines.map((line) => `${fold(line)}\r\n`).join("");
}

/** A dose that is due or late can be given today at the earliest, so its event is today and not on a past day. */
function groupByVisit(plan: Plan, today: CalendarDate): Visit[] {
  const visits = new Map<string, Visit>();
  for (const dose of plan.doses) {
    if (!dose.date) continue;
    const given = dose.status === "given";
    const date = given ? dose.date : latest(dose.date, today);
    const key = `${date} ${given}`;
    const visit = visits.get(key) ?? { date, given, doses: [] };
    visit.doses.push(dose);
    visits.set(key, visit);
  }
  return [...visits.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function writeEvent(visit: Visit, input: CalendarInput): string[] {
  const { calendarId, childLabel, generatedAt } = input;
  const [firstDose] = visit.doses;
  if (!firstDose) throw new Error("A visit has no doses");
  const late = visit.doses.some((dose) => dose.status === "late");
  const title = visit.given ? "Vaccines given" : late ? "Vaccines late" : "Vaccines due";

  return [
    "BEGIN:VEVENT",
    // From the dose and not from the date, so that a visit that moves stays the same event.
    `UID:${calendarId}-${firstDose.doseId}@cradlepath`,
    `DTSTAMP:${utcStamp(generatedAt)}`,
    `DTSTART;VALUE=DATE:${compact(visit.date)}`,
    `DTEND;VALUE=DATE:${compact(addDays(visit.date, 1))}`,
    `SUMMARY:${escapeText(`${title}: ${childLabel}`)}`,
    `DESCRIPTION:${escapeText(describe(visit, input.plan))}`,
    "TRANSP:TRANSPARENT",
    ...(visit.given ? [] : writeReminder(title)),
    "END:VEVENT",
  ];
}

function writeReminder(title: string): string[] {
  return ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(title)}`, `TRIGGER:${REMINDER_BEFORE_START}`, "END:VALARM"];
}

function describe(visit: Visit, plan: Plan): string {
  const lines = visit.doses.map((dose) => `- ${dose.label}. ${[dose.reason, ...dose.checks].join(" ")}`);
  if (visit.given) return lines.join("\n");

  // Without this, a dose that has no date would be missing from the calendar with no message.
  const isNextVisit = visit.doses.some((dose) => plan.nextVisit?.doseIds.includes(dose.doseId));
  const questions = isNextVisit ? plan.doses.filter((dose) => dose.status === "ask-clinic") : [];
  if (questions.length > 0) lines.push("", "Ask the health worker about:", ...questions.map((dose) => `- ${dose.label}. ${dose.reason}`));

  if (visit.doses.some((dose) => !dose.confirmed)) lines.push("", "These dates are not confirmed by an official source.");
  lines.push("", "Take the card. The card and the health worker are always right. This is not medical advice.");
  return lines.join("\n");
}

/** A line break in a name must not start a new line in the file, because that line could be a false event. */
function escapeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\n/g, "\\n");
}

/** RFC 5545 counts bytes and not letters, and a letter must not be cut in two. */
function fold(line: string): string {
  let folded = "";
  let bytes = 0;
  for (const letter of line) {
    const size = Buffer.byteLength(letter);
    if (bytes + size > MAX_LINE_BYTES) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += letter;
    bytes += size;
  }
  return folded;
}

function compact(date: CalendarDate): string {
  return date.replaceAll("-", "");
}

function utcStamp(moment: Date): string {
  return moment.toISOString().replace(/[-:]|\.\d{3}/g, "");
}
