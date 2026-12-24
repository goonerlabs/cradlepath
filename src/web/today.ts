import type { CalendarDate } from "../schedule/calendar-date.ts";

/** The clinics are in Nigeria, so the day changes at midnight there and not at midnight on the server. */
const CLINIC_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" });

export function clinicDay(now: Date): CalendarDate {
  const parts = Object.fromEntries(CLINIC_DAY.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
