import type { CalendarDate, Duration } from "./calendar-date.ts";

export interface Source {
  title: string;
  publisher: string;
  url: string;
  version: string;
  /** False for a draft or a community copy. A rule from such a source is never shown as confirmed. */
  official: boolean;
}

export interface DoseRule {
  id: string;
  label: string;
  /** The age at which the national schedule gives the dose. */
  age: Duration;
  ageSource: string;
  /** The smallest gap after the dose before it in the series. Required for each dose after the first. */
  minGap?: Duration;
  /** The gap that the source prefers, when it is longer than the smallest gap. Used to plan, not to check. */
  usualGap?: Duration;
  gapSource?: string;
}

export interface SeriesRule {
  id: string;
  name: string;
  protectsAgainst: string;
  doses: DoseRule[];
  /** After this age the app gives no date and says: ask the health worker. */
  lastAge?: { age: Duration; source: string };
  /** A child who starts after this age can need another number of doses, so the app gives no date. */
  lateStart?: { after: Duration; source: string };
  /** Given only in some states, so a parent sees it only after the clinic says that it gives it. */
  regional?: true;
  onlyFor?: "girl";
}

/** Vaccines that are given on the same day, or with a gap. */
export interface SpacingRule {
  series: string[];
  minGap: Duration;
  source: string;
}

export interface Schedule {
  id: string;
  country: string;
  version: string;
  /** Our choice, not a medical rule: a dose is "due" for this number of days, then "late". */
  lateAfterDays: number;
  sources: Record<string, Source>;
  series: SeriesRule[];
  spacing: SpacingRule[];
}

export interface GivenDose {
  doseId: string;
  date: CalendarDate;
}

export interface Child {
  birthDate: CalendarDate;
  sex?: "girl" | "boy";
  given: GivenDose[];
  /** The regional series that the clinic gives, for example "malaria". */
  regionalSeries?: string[];
}

export type DoseStatus = "given" | "late" | "due" | "upcoming" | "ask-clinic";

export interface PlannedDose {
  doseId: string;
  seriesId: string;
  label: string;
  protectsAgainst: string;
  status: DoseStatus;
  /** The day it was given, or the first day on which it is due. Absent only for "ask-clinic". */
  date?: CalendarDate;
  /** Why this date, in words for a parent. */
  reason: string;
  /** Things to show to the health worker. The card stays correct: the app never changes a given dose. */
  checks: string[];
  sources: string[];
  /** True only when each source of this rule is official. */
  confirmed: boolean;
}

export interface Plan {
  scheduleVersion: string;
  doses: PlannedDose[];
  /** The next day to go to the clinic and what is due then. Absent when nothing is left to plan. */
  nextVisit?: { date: CalendarDate; doseIds: string[] };
}
