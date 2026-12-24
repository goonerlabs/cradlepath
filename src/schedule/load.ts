import { readFileSync } from "node:fs";
import type { Schedule } from "./types.ts";

const NIGERIA = new URL("../../schedules/ng-routine.json", import.meta.url);

export function loadNigeriaSchedule(): Schedule {
  const schedule = JSON.parse(readFileSync(NIGERIA, "utf8")) as Schedule;
  assertValidSchedule(schedule);
  return schedule;
}

/** A mistake in the data must stop the app. It must not become a wrong date for a child. */
export function assertValidSchedule(schedule: Schedule): void {
  const problems: string[] = [];
  const checkSource = (owner: string, source: string | undefined): void => {
    if (!source || !schedule.sources[source]) problems.push(`${owner}: unknown source "${source}"`);
  };

  const doseIds = new Set<string>();
  for (const series of schedule.series) {
    if (series.doses.length === 0) problems.push(`${series.id}: no doses`);
    if (series.lastAge) checkSource(series.id, series.lastAge.source);
    if (series.lateStart) checkSource(series.id, series.lateStart.source);
    for (const [index, dose] of series.doses.entries()) {
      if (doseIds.has(dose.id)) problems.push(`${dose.id}: used two times`);
      doseIds.add(dose.id);
      checkSource(dose.id, dose.ageSource);
      if (index === 0) continue;
      if (!dose.minGap) problems.push(`${dose.id}: no smallest gap after the dose before it`);
      checkSource(dose.id, dose.gapSource);
    }
  }

  const seriesIds = new Set(schedule.series.map((series) => series.id));
  for (const rule of schedule.spacing) {
    checkSource("spacing", rule.source);
    for (const id of rule.series) if (!seriesIds.has(id)) problems.push(`spacing: unknown series "${id}"`);
  }

  if (problems.length > 0) throw new Error(`Schedule ${schedule.id} is not valid:\n${problems.join("\n")}`);
}
