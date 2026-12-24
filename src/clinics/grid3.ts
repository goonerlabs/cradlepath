import type { Clinic } from "./types.ts";

/** The fields that we use from the GRID3 list of health facilities. */
export interface Grid3Record {
  unique_id: string;
  facility_name: string;
  ward_standard: string;
  lga_standard: string;
  latitude: number | null;
  longitude: number | null;
  functional: string | null;
  input_data_sources: string;
}

/**
 * Keeps the centres that are on the list of the national agency for primary care (NPHCDA). The other records include
 * clinics for staff, students and soldiers. A centre without a position cannot be sorted by distance, so it stays out.
 */
export function toClinics(records: Grid3Record[]): Clinic[] {
  return records
    .filter((record) => record.functional !== "Not-Functional" && record.input_data_sources.split(/,\s*/).includes("nphcda"))
    .flatMap(({ unique_id: id, facility_name: name, ward_standard: ward, lga_standard: area, latitude, longitude }) =>
      latitude === null || longitude === null ? [] : [{ id, name, ward, area, latitude: round(latitude), longitude: round(longitude) }])
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Five decimals is about one metre, which is better than the measurement. */
function round(degrees: number): number {
  return Math.round(degrees * 1e5) / 1e5;
}
