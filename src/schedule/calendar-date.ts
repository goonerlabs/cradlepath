import { InvalidInput } from "../invalid-input.ts";

/** A day with no time and no time zone, as YYYY-MM-DD. Two such strings compare correctly with < and >. */
export type CalendarDate = string;

/** An age or a gap. Clinics count early ages in weeks and later ages in months, so the two stay separate. */
export type Duration = { days: number } | { weeks: number } | { months: number };

const MS_PER_DAY = 86_400_000;

export function parseCalendarDate(value: string, field: string): CalendarDate {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : undefined;
  if (!parsed || Number.isNaN(parsed.getTime()) || format(parsed) !== value) {
    throw new InvalidInput(`${field} must be a real date as YYYY-MM-DD, got "${value}"`);
  }
  return value;
}

export function addDuration(date: CalendarDate, duration: Duration): CalendarDate {
  if ("months" in duration) return addMonths(date, duration.months);
  return addDays(date, "weeks" in duration ? duration.weeks * 7 : duration.days);
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  return format(new Date(toUtc(date).getTime() + days * MS_PER_DAY));
}

export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / MS_PER_DAY);
}

export function latest(first: CalendarDate, ...others: CalendarDate[]): CalendarDate {
  return others.reduce((max, date) => (date > max ? date : max), first);
}

/** 31 August plus 6 months is 28 or 29 February: the last day of the month, never a day in March. */
function addMonths(date: CalendarDate, months: number): CalendarDate {
  const start = toUtc(date);
  const lastDayOfTarget = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months + 1, 0));
  const day = Math.min(start.getUTCDate(), lastDayOfTarget.getUTCDate());
  return format(new Date(Date.UTC(lastDayOfTarget.getUTCFullYear(), lastDayOfTarget.getUTCMonth(), day)));
}

function toUtc(date: CalendarDate): Date {
  return new Date(`${date}T00:00:00Z`);
}

function format(date: Date): CalendarDate {
  return date.toISOString().slice(0, 10);
}
