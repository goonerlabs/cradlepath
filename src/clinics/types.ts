import type { CalendarDate } from "../schedule/calendar-date.ts";

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface Clinic {
  id: string;
  name: string;
  ward: string;
  /** The local government area. */
  area: string;
  latitude: number;
  longitude: number;
}

export interface ClinicSource {
  title: string;
  publisher: string;
  url: string;
  licence: string;
  readOn: CalendarDate;
}

export interface ClinicFile {
  state: string;
  source: ClinicSource;
  clinics: Clinic[];
}

/** Somebody told that this clinic gives vaccines. Without `vaccinationDays`, the days are not known. */
export interface Confirmation {
  clinicId: string;
  vaccinationDays?: Weekday[];
  postnatalCare?: true;
  /** Who told it, for example "The clinic, by phone". Never the name of a person. */
  confirmedBy: string;
  confirmedOn: CalendarDate;
  url?: string;
}

export interface ClinicList {
  state: string;
  source: ClinicSource;
  clinics: (Clinic & { confirmation?: Omit<Confirmation, "clinicId"> })[];
}
