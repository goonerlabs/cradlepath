import type { CalendarDate } from "./calendar-date.ts";

/** The clinics are in Nigeria, so the day changes at midnight there and not at midnight on the server. */
const CLINIC_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" });

export function clinicDay(now: Date): CalendarDate {
  const parts = Object.fromEntries(CLINIC_DAY.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const CLINIC_HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Lagos", hour: "2-digit", hourCycle: "h23" });

/** The hour of the day in Nigeria, from 0 to 23. */
export function clinicHour(now: Date): number {
  return Number(CLINIC_HOUR.format(now));
}
