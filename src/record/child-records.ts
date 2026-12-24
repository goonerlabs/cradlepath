import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "../database/transaction.ts";
import { InvalidInput } from "../invalid-input.ts";
import type { CalendarDate } from "../schedule/calendar-date.ts";
import { planDoses } from "../schedule/plan.ts";
import type { Child, GivenDose, Plan, Schedule } from "../schedule/types.ts";

export interface ChildDetails {
  /** The name that the parent chose. It does not need to be the real name. */
  label: string;
  birthDate: CalendarDate;
  sex?: "girl" | "boy";
  regionalSeries?: string[];
}

export interface RecordedDose extends GivenDose {
  place?: string;
  batchNumber?: string;
}

export interface ChildRecord extends ChildDetails {
  id: string;
  regionalSeries: string[];
  given: RecordedDose[];
}

/** Who asks, and for which child. Each function below checks that the two belong together. */
export interface Access {
  parentId: string;
  childId: string;
}

/** The same answer for "does not exist" and "is not yours", so that nobody can test which children exist. */
export class ChildNotFound extends Error {
  constructor() {
    super("Child not found");
    this.name = "ChildNotFound";
  }
}

interface Context {
  pool: Pool;
  schedule: Schedule;
}

interface ChildRow {
  id: string;
  label: string;
  birth_date: CalendarDate;
  sex: "girl" | "boy" | null;
  regional_series: string[];
}

interface DoseRow {
  dose_id: string;
  given_on: CalendarDate;
  place: string | null;
  batch_number: string | null;
}

const MAX_LABEL = 60;
const MAX_PLACE = 120;
const MAX_BATCH_NUMBER = 40;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function addChild({ pool, schedule }: Context, input: { parentId: string; details: ChildDetails; today: CalendarDate }): Promise<string> {
  const details = cleanDetails(input.details);
  planDoses({ schedule, today: input.today, child: { ...details, given: [] } });
  const id = randomUUID();
  await inTransaction(pool, async (client) => {
    await client.query(
      "INSERT INTO child (id, label, birth_date, sex, regional_series) VALUES ($1, $2, $3, $4, $5)",
      [id, details.label, details.birthDate, details.sex ?? null, details.regionalSeries],
    );
    await client.query("INSERT INTO child_parent (child_id, parent_id) VALUES ($1, $2)", [id, input.parentId]);
  });
  return id;
}

export async function listChildren({ pool }: Pick<Context, "pool">, parentId: string): Promise<{ id: string; label: string }[]> {
  const { rows } = await pool.query<{ id: string; label: string }>(
    "SELECT id, label FROM child JOIN child_parent ON child_id = child.id WHERE parent_id = $1 ORDER BY created_at, id",
    [parentId],
  );
  return rows;
}

export async function readChild({ pool }: Pick<Context, "pool">, access: Access): Promise<ChildRecord> {
  return inTransaction(pool, (client) => loadChild(client, access, "to read"));
}

export async function planForChild({ pool, schedule }: Context, input: { access: Access; today: CalendarDate }): Promise<Plan> {
  return planDoses({ schedule, today: input.today, child: await readChild({ pool }, input.access) });
}

/** Replaces all the details. A new birth date must also be correct for the doses that are on the record. */
export async function changeDetails(context: Context, input: { access: Access; details: ChildDetails; today: CalendarDate }): Promise<void> {
  const details = cleanDetails(input.details);
  await changeRecord(context, input, {
    change: (record) => ({ ...details, given: record.given }),
    save: (client) => client.query(
      "UPDATE child SET label = $2, birth_date = $3, sex = $4, regional_series = $5 WHERE id = $1",
      [input.access.childId, details.label, details.birthDate, details.sex ?? null, details.regionalSeries],
    ),
  });
}

/** Adds a dose from the card. A dose that is already on the record is refused: use correctDose. */
export async function recordDose(context: Context, input: { access: Access; dose: RecordedDose; today: CalendarDate }): Promise<void> {
  const dose = cleanDose(input.dose);
  await changeRecord(context, input, {
    change: (record) => ({ ...record, given: [...record.given, dose] }),
    save: (client) => client.query(
      "INSERT INTO given_dose (child_id, dose_id, given_on, place, batch_number, recorded_by) VALUES ($1, $2, $3, $4, $5, $6)",
      doseValues(input.access, dose),
    ),
  });
}

export async function correctDose(context: Context, input: { access: Access; dose: RecordedDose; today: CalendarDate }): Promise<void> {
  const dose = cleanDose(input.dose);
  await changeRecord(context, input, {
    change: (record) => ({ ...record, given: [...withoutDose(record, dose.doseId), dose] }),
    save: (client) => client.query(
      `UPDATE given_dose SET given_on = $3, place = $4, batch_number = $5, recorded_by = $6, recorded_at = now()
       WHERE child_id = $1 AND dose_id = $2`,
      doseValues(input.access, dose),
    ),
  });
}

/** For a dose that was recorded by mistake. */
export async function removeDose(context: Context, input: { access: Access; doseId: string; today: CalendarDate }): Promise<void> {
  await changeRecord(context, input, {
    change: (record) => ({ ...record, given: withoutDose(record, input.doseId) }),
    save: (client) => client.query("DELETE FROM given_dose WHERE child_id = $1 AND dose_id = $2", [input.access.childId, input.doseId]),
  });
}

/**
 * Saves a change only when a plan can be made from the changed record. The rules for a card stay in planDoses,
 * and a record that it refuses never reaches the database.
 */
async function changeRecord(
  { pool, schedule }: Context,
  { access, today }: { access: Access; today: CalendarDate },
  { change, save }: { change: (record: ChildRecord) => Child; save: (client: PoolClient) => Promise<unknown> },
): Promise<void> {
  await inTransaction(pool, async (client) => {
    const changed = change(await loadChild(client, access, "to change"));
    planDoses({ schedule, today, child: changed });
    await save(client);
  });
}

/** "to change" locks the child, so that two parents who write at the same moment wait for each other. */
export async function loadChild(client: PoolClient, { parentId, childId }: Access, purpose: "to read" | "to change"): Promise<ChildRecord> {
  if (!UUID.test(parentId) || !UUID.test(childId)) throw new ChildNotFound();
  // Dates are read as text, because the driver makes a local time from a date and can move it to another day.
  const { rows: [child] } = await client.query<ChildRow>(
    `SELECT child.id, label, to_char(birth_date, 'YYYY-MM-DD') AS birth_date, sex, regional_series
     FROM child JOIN child_parent ON child_parent.child_id = child.id
     WHERE child.id = $1 AND parent_id = $2 ${purpose === "to change" ? "FOR UPDATE OF child" : ""}`,
    [childId, parentId],
  );
  if (!child) throw new ChildNotFound();
  const { rows: doses } = await client.query<DoseRow>(
    `SELECT dose_id, to_char(given_on, 'YYYY-MM-DD') AS given_on, place, batch_number
     FROM given_dose WHERE child_id = $1 ORDER BY given_dose.given_on, dose_id`,
    [childId],
  );
  return {
    id: child.id,
    label: child.label,
    birthDate: child.birth_date,
    ...(child.sex && { sex: child.sex }),
    regionalSeries: child.regional_series,
    given: doses.map((dose) => ({
      doseId: dose.dose_id,
      date: dose.given_on,
      ...(dose.place && { place: dose.place }),
      ...(dose.batch_number && { batchNumber: dose.batch_number }),
    })),
  };
}

function withoutDose(record: ChildRecord, doseId: string): RecordedDose[] {
  const others = record.given.filter((dose) => dose.doseId !== doseId);
  if (others.length === record.given.length) throw new InvalidInput(`${doseId} is not on the record`);
  return others;
}

function doseValues({ childId, parentId }: Access, dose: RecordedDose): (string | null)[] {
  return [childId, dose.doseId, dose.date, dose.place ?? null, dose.batchNumber ?? null, parentId];
}

function cleanDetails(details: ChildDetails): ChildDetails & { regionalSeries: string[] } {
  const label = cleanText(details.label, { field: "label", max: MAX_LABEL });
  if (!label) throw new InvalidInput("label is empty");
  if (details.sex !== undefined && details.sex !== "girl" && details.sex !== "boy") throw new InvalidInput("sex must be girl or boy");
  return {
    label,
    birthDate: details.birthDate,
    ...(details.sex && { sex: details.sex }),
    regionalSeries: [...new Set(details.regionalSeries)],
  };
}

function cleanDose(dose: RecordedDose): RecordedDose {
  const place = cleanText(dose.place ?? "", { field: "place", max: MAX_PLACE });
  const batchNumber = cleanText(dose.batchNumber ?? "", { field: "batchNumber", max: MAX_BATCH_NUMBER });
  return { doseId: dose.doseId, date: dose.date, ...(place && { place }), ...(batchNumber && { batchNumber }) };
}

function cleanText(text: string, { field, max }: { field: string; max: number }): string {
  const cleaned = text.replace(/\p{Cc}+/gu, " ").trim();
  if (cleaned.length > max) throw new InvalidInput(`${field} has more than ${max} characters`);
  return cleaned;
}
