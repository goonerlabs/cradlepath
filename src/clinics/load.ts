import { readFileSync } from "node:fs";
import { parseCalendarDate } from "../schedule/calendar-date.ts";
import { WEEKDAYS } from "./types.ts";
import type { ClinicFile, ClinicList, Confirmation } from "./types.ts";

const FOLDER = new URL("../../clinics/", import.meta.url);
/** A box around Nigeria. A position outside it is a mistake, for example the two numbers in the wrong order. */
const NIGERIA = { south: 4, north: 14, west: 2.5, east: 15 };

export function loadClinics(): ClinicList {
  const { confirmations } = readJson<{ confirmations: Confirmation[] }>("confirmations.json");
  return joinClinics(readJson<ClinicFile>("oyo.json"), confirmations);
}

function readJson<Content>(name: string): Content {
  return JSON.parse(readFileSync(new URL(name, FOLDER), "utf8")) as Content;
}

/** A mistake in the data must stop the app. It must not send a parent to a wrong place or on a wrong day. */
export function joinClinics(file: ClinicFile, confirmations: Confirmation[]): ClinicList {
  const problems: string[] = [];
  const clinicIds = new Set<string>();
  for (const { id, name, ward, area, latitude, longitude } of file.clinics) {
    if (clinicIds.has(id)) problems.push(`${id}: used two times`);
    clinicIds.add(id);
    if (!name || !ward || !area) problems.push(`${id}: no name, ward or area`);
    const isInside = latitude > NIGERIA.south && latitude < NIGERIA.north && longitude > NIGERIA.west && longitude < NIGERIA.east;
    if (!isInside) problems.push(`${id}: the position is not in Nigeria`);
  }

  const byClinic = new Map<string, Omit<Confirmation, "clinicId">>();
  for (const { clinicId, ...confirmation } of confirmations) {
    if (!clinicIds.has(clinicId)) problems.push(`confirmation: unknown clinic "${clinicId}"`);
    if (byClinic.has(clinicId)) problems.push(`${clinicId}: confirmed two times`);
    byClinic.set(clinicId, confirmation);
    problems.push(...problemsOf(confirmation).map((problem) => `${clinicId}: ${problem}`));
  }

  if (problems.length > 0) throw new Error(`The clinics of ${file.state} are not valid:\n${problems.join("\n")}`);
  const clinics = file.clinics.map((clinic) => {
    const confirmation = byClinic.get(clinic.id);
    return confirmation ? { ...clinic, confirmation } : clinic;
  });
  return { state: file.state, source: file.source, clinics };
}

function problemsOf({ vaccinationDays, confirmedBy, confirmedOn, url }: Omit<Confirmation, "clinicId">): string[] {
  const problems: string[] = [];
  if (!confirmedBy) problems.push("does not tell who confirmed it");
  if (vaccinationDays?.length === 0) problems.push("has an empty list of days");
  for (const day of vaccinationDays ?? []) if (!WEEKDAYS.includes(day)) problems.push(`unknown day "${day}"`);
  // The page makes a link of it, and another kind of address could run code there.
  if (url !== undefined && !url.startsWith("https://")) problems.push("the address of the source is not https");
  try {
    parseCalendarDate(confirmedOn, "confirmedOn");
  } catch (error) {
    problems.push((error as Error).message);
  }
  return problems;
}
