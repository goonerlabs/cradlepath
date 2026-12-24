import { InvalidInput } from "../invalid-input.ts";
import { addDays, addDuration, daysBetween, latest, parseCalendarDate } from "./calendar-date.ts";
import type { CalendarDate, Duration } from "./calendar-date.ts";
import type { Child, DoseRule, Plan, PlannedDose, Schedule, SeriesRule, SpacingRule } from "./types.ts";

interface PlanInput {
  child: Child;
  schedule: Schedule;
  /** The day of the request comes in as a value, so that the same input always gives the same plan. */
  today: CalendarDate;
}

interface SeriesContext extends PlanInput {
  series: SeriesRule;
  givenDates: Map<string, CalendarDate>;
}

/** Tells for each dose if it is given, late, due or next, and on which date and by which rule. */
export function planDoses(input: PlanInput): Plan {
  const givenDates = readGivenDates(input);
  const doses = input.schedule.series
    .filter((series) => appliesTo(series, input.child, givenDates))
    .flatMap((series) => planSeries({ ...input, series, givenDates }));
  const nextVisit = findNextVisit(doses, input.today);
  return { scheduleVersion: input.schedule.version, doses, ...(nextVisit && { nextVisit }) };
}

function readGivenDates({ child, schedule, today }: PlanInput): Map<string, CalendarDate> {
  parseCalendarDate(today, "today");
  parseCalendarDate(child.birthDate, "birthDate");
  if (child.birthDate > today) throw new InvalidInput("birthDate is in the future");

  const knownIds = new Set(schedule.series.flatMap((series) => series.doses.map((dose) => dose.id)));
  const seriesIds = new Set(schedule.series.map((series) => series.id));
  for (const id of child.regionalSeries ?? []) {
    if (!seriesIds.has(id)) throw new InvalidInput(`Unknown series "${id}"`);
  }

  const dates = new Map<string, CalendarDate>();
  for (const { doseId, date } of child.given) {
    parseCalendarDate(date, doseId);
    if (!knownIds.has(doseId)) throw new InvalidInput(`Unknown dose "${doseId}"`);
    if (dates.has(doseId)) throw new InvalidInput(`${doseId} is recorded two times`);
    if (date < child.birthDate) throw new InvalidInput(`${doseId} is before the birth date`);
    if (date > today) throw new InvalidInput(`${doseId} is in the future`);
    dates.set(doseId, date);
  }
  return dates;
}

/** A dose on the card always shows, also when the series is not usual for this child. */
function appliesTo(series: SeriesRule, child: Child, givenDates: Map<string, CalendarDate>): boolean {
  if (series.doses.some((dose) => givenDates.has(dose.id))) return true;
  if (series.regional && !child.regionalSeries?.includes(series.id)) return false;
  return !(series.onlyFor === "girl" && child.sex === "boy");
}

function planSeries(context: SeriesContext): PlannedDose[] {
  const { series, givenDates } = context;
  const lastGivenIndex = series.doses.findLastIndex((dose) => givenDates.has(dose.id));
  const planned: PlannedDose[] = [];
  let previousDate: CalendarDate | undefined;

  for (const [index, dose] of series.doses.entries()) {
    const givenDate = givenDates.get(dose.id);
    let next: PlannedDose;
    if (givenDate) next = describeGiven(context, dose, givenDate, previousDate);
    else if (index < lastGivenIndex) next = askClinic(context, dose, "A later dose is on the card, but this one is not. Ask the health worker to check the card.");
    else next = planOpenDose(context, dose, { previousDate, previousStatus: planned.at(-1)?.status });

    planned.push(next);
    // A late dose can be given today at the earliest, so the dose after it moves with it.
    if (next.date) previousDate = givenDate ?? latest(next.date, context.today);
  }
  return planned;
}

function describeGiven(context: SeriesContext, dose: DoseRule, date: CalendarDate, previousDate?: CalendarDate): PlannedDose {
  const checks: string[] = [];
  const firstAllowed = previousDate && dose.minGap ? addDuration(previousDate, dose.minGap) : addDuration(context.child.birthDate, dose.age);
  if (date < firstAllowed) {
    const days = daysBetween(date, firstAllowed);
    checks.push(`Given ${days} ${days === 1 ? "day" : "days"} before the usual first date. Ask the health worker if it counts.`);
  }
  for (const other of closeLiveDoses(context, date)) {
    checks.push(`Given less than ${inWords(other.rule.minGap)} from ${other.label}. Ask the health worker if it counts.`);
  }
  return { ...baseOf(context, dose), status: "given", date, reason: "It is on the card.", checks };
}

function planOpenDose(
  context: SeriesContext,
  dose: DoseRule,
  previous: { previousDate: CalendarDate | undefined; previousStatus: PlannedDose["status"] | undefined },
): PlannedDose {
  const { child, series, today, schedule, givenDates } = context;
  if (previous.previousStatus === "ask-clinic") return askClinic(context, dose, "The dose before this one needs an answer from the health worker first.");

  const started = series.doses.some((other) => givenDates.has(other.id));
  if (series.lateStart && !started && today > addDuration(child.birthDate, series.lateStart.after)) {
    return askClinic(context, dose, `A child who starts after ${inWords(series.lateStart.after)} can need another number of doses.`, series.lateStart.source);
  }

  const atAge = addDuration(child.birthDate, dose.age);
  const gap = dose.usualGap ?? dose.minGap;
  const afterGap = previous.previousDate && gap ? addDuration(previous.previousDate, gap) : atAge;
  const beforeSpacing = latest(atAge, afterGap);
  const { date, movedBy } = moveForSpacing(context, beforeSpacing);

  if (series.lastAge && latest(date, today) > addDuration(child.birthDate, series.lastAge.age)) {
    return askClinic(context, dose, "The usual time for this dose has passed.", series.lastAge.source);
  }

  const base = baseOf(context, dose, movedBy ? [movedBy.source] : []);
  let reason = `The schedule gives it at ${inWords(dose.age)}.`;
  if (movedBy) reason = `It needs ${inWords(movedBy.minGap)} after another live vaccine, or the same day.`;
  else if (afterGap > atAge && gap) reason = `It comes ${dose.usualGap ? "usually" : "at least"} ${inWords(gap)} after the dose before it.`;
  return { ...base, status: statusOn(date, today, schedule.lateAfterDays), date, reason, checks: [] };
}

function statusOn(date: CalendarDate, today: CalendarDate, lateAfterDays: number): "upcoming" | "due" | "late" {
  if (date > today) return "upcoming";
  return today > addDays(date, lateAfterDays) ? "late" : "due";
}

/** An open dose is given today at the earliest, so the gap is counted from that day and not from a past due date. */
function moveForSpacing(context: SeriesContext, date: CalendarDate): { date: CalendarDate; movedBy?: SpacingRule } {
  const earliest = latest(date, context.today);
  const [closest] = closeLiveDoses(context, earliest).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!closest) return { date };
  return { date: addDuration(closest.date, closest.rule.minGap), movedBy: closest.rule };
}

/** Given doses of another series that are too close to the date, but not on the same day. */
function closeLiveDoses({ schedule, series, givenDates }: SeriesContext, date: CalendarDate) {
  return schedule.spacing
    .filter((rule) => rule.series.includes(series.id))
    .flatMap((rule) =>
      schedule.series
        .filter((other) => other.id !== series.id && rule.series.includes(other.id))
        .flatMap((other) => other.doses)
        .flatMap((dose) => {
          const given = givenDates.get(dose.id);
          return given ? [{ rule, label: dose.label, date: given }] : [];
        })
        .filter((other) => other.date < date && date < addDuration(other.date, rule.minGap)),
    );
}

function askClinic(context: SeriesContext, dose: DoseRule, reason: string, source?: string): PlannedDose {
  return { ...baseOf(context, dose, source ? [source] : []), status: "ask-clinic", reason, checks: ["Ask the health worker."] };
}

function baseOf({ series, schedule }: SeriesContext, dose: DoseRule, extraSources: string[] = []) {
  const sources = [...new Set([dose.ageSource, ...(dose.gapSource ? [dose.gapSource] : []), ...extraSources])];
  const confirmed = sources.every((id) => schedule.sources[id]?.official === true);
  return { doseId: dose.id, seriesId: series.id, label: dose.label, protectsAgainst: series.protectsAgainst, sources, confirmed };
}

function findNextVisit(doses: PlannedDose[], today: CalendarDate): Plan["nextVisit"] {
  const open = doses.flatMap(({ doseId, status, date }) =>
    date && status !== "given" ? [{ doseId, date: latest(date, today) }] : [],
  );
  const date = open.map((dose) => dose.date).sort()[0];
  return date ? { date, doseIds: open.filter((dose) => dose.date === date).map((dose) => dose.doseId) } : undefined;
}

function inWords(duration: Duration): string {
  const [unit, count] = Object.entries(duration)[0] as [string, number];
  if (count === 0) return "birth";
  if (unit === "months" && count >= 24 && count % 12 === 0) return `${count / 12} years`;
  return `${count} ${count === 1 ? unit.slice(0, -1) : unit}`;
}
