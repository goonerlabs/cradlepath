import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import type { PoolClient } from "pg";
import { migrate } from "../../src/database/migrate.ts";
import {
  addChild, changeDetails, ChildNotFound, correctDose, planForChild, readChild, recordDose, removeDose,
} from "../../src/record/child-records.ts";
import type { Access, ChildDetails } from "../../src/record/child-records.ts";
import { loadNigeriaSchedule } from "../../src/schedule/load.ts";
import { openTestDatabase } from "./test-database.ts";
import type { TestDatabase } from "./test-database.ts";

// All children in these tests are invented.
const today = "2030-03-01";
const BABY: ChildDetails = { label: "Baby A", birthDate: "2030-01-01", sex: "girl" };
const PENTA_1 = { doseId: "penta-1", date: "2030-02-12" };

let database: TestDatabase;
let context: Parameters<typeof addChild>[0];

before(async () => {
  database = await openTestDatabase();
  await migrate(database.pool);
  context = { pool: database.pool, schedule: loadNigeriaSchedule() };
});
after(() => database?.close());

async function newParent(): Promise<string> {
  const id = randomUUID();
  await database.pool.query(
    "INSERT INTO parent (id, email, password_hash, consent_version, consented_at) VALUES ($1, $2, 'none', 'test', now())",
    [id, `${id}@example.com`],
  );
  return id;
}

async function newChild(details = BABY): Promise<Access> {
  const parentId = await newParent();
  return { parentId, childId: await addChild(context, { parentId, details, today }) };
}

async function givenOn(access: Access): Promise<Record<string, string>> {
  const { given } = await readChild(context, access);
  return Object.fromEntries(given.map((dose) => [dose.doseId, dose.date]));
}

test("a second migration run changes nothing, also when two servers start together", async () => {
  const fresh = await openTestDatabase();
  try {
    const runs = await Promise.all([migrate(fresh.pool), migrate(fresh.pool)]);
    assert.deepEqual(runs.flat(), ["001_child_record.sql", "002_sign_in.sql", "003_calendar_link.sql", "004_invitation.sql", "005_email.sql", "006_card_photo.sql"]);
  } finally {
    await fresh.close();
  }
});

test("a new child is read back with the same details", async () => {
  const access = await newChild({ ...BABY, label: "  Baby\nA ", regionalSeries: ["malaria", "malaria"] });
  assert.deepEqual(await readChild(context, access), { id: access.childId, ...BABY, regionalSeries: ["malaria"], given: [] });
  const unknownSex = await readChild(context, await newChild({ label: "B", birthDate: "2030-01-01" }));
  assert.equal("sex" in unknownSex, false);
});

test("a recorded dose is kept with its place and batch number, and it moves the plan", async () => {
  const access = await newChild();
  const dose = { ...PENTA_1, date: "2030-02-20", place: "Clinic A", batchNumber: "LOT-7" };
  await recordDose(context, { access, dose, today });
  assert.deepEqual((await readChild(context, access)).given, [dose]);
  const plan = await planForChild(context, { access, today });
  assert.equal(plan.doses.find((planned) => planned.doseId === "penta-2")?.date, "2030-03-20");
});

test("a dose is corrected or removed only when it is on the record", async () => {
  const access = await newChild();
  await assert.rejects(correctDose(context, { access, dose: PENTA_1, today }), /penta-1 is not on the record/);
  await assert.rejects(removeDose(context, { access, doseId: "penta-1", today }), /penta-1 is not on the record/);

  await recordDose(context, { access, dose: { ...PENTA_1, place: "Clinic A" }, today });
  await correctDose(context, { access, dose: { ...PENTA_1, date: "2030-02-14" }, today });
  assert.deepEqual((await readChild(context, access)).given, [{ doseId: "penta-1", date: "2030-02-14" }]);
  await removeDose(context, { access, doseId: "penta-1", today });
  assert.deepEqual(await givenOn(access), {});
});

test("a record that the plan refuses is not saved", async () => {
  const access = await newChild();
  await recordDose(context, { access, dose: PENTA_1, today });
  const refused: [string, string, RegExp][] = [
    ["penta-1", "2030-02-13", /recorded two times/],
    ["penta-2", "2030-03-02", /in the future/],
    ["bcg", "2029-12-31", /before the birth date/],
    ["bcg", "2030-02-30", /real date/],
    ["other", "2030-02-13", /Unknown dose/],
  ];
  for (const [doseId, date, message] of refused) {
    await assert.rejects(recordDose(context, { access, dose: { doseId, date }, today }), message);
  }
  await assert.rejects(changeDetails(context, { access, details: { ...BABY, birthDate: "2030-02-13" }, today }), /before the birth date/);
  assert.deepEqual(await givenOn(access), { "penta-1": "2030-02-12" });
  assert.equal((await readChild(context, access)).birthDate, "2030-01-01");
});

test("a corrected birth date moves the plan and keeps the doses", async () => {
  const access = await newChild();
  await recordDose(context, { access, dose: PENTA_1, today });
  await changeDetails(context, { access, details: { label: "Baby B", birthDate: "2030-01-03" }, today });
  assert.deepEqual(await readChild(context, access), {
    id: access.childId, label: "Baby B", birthDate: "2030-01-03", regionalSeries: [], given: [PENTA_1],
  });
  const plan = await planForChild(context, { access, today });
  assert.equal(plan.doses.find((dose) => dose.doseId === "pcv-1")?.date, "2030-02-14");
});

test("wrong details are refused before a child is made", async () => {
  const parentId = await newParent();
  const wrong: [Partial<ChildDetails>, RegExp][] = [
    [{ label: " \n " }, /label is empty/],
    [{ label: "x".repeat(61) }, /label has more than 60/],
    [{ birthDate: "2030-03-02" }, /in the future/],
    [{ sex: "other" as "girl" }, /sex must be/],
    [{ regionalSeries: ["none"] }, /Unknown series/],
  ];
  for (const [change, message] of wrong) {
    await assert.rejects(addChild(context, { parentId, details: { ...BABY, ...change }, today }), message);
  }
  const { rows } = await database.pool.query("SELECT 1 FROM child_parent WHERE parent_id = $1", [parentId]);
  assert.equal(rows.length, 0);
});

test("a parent who is not linked to the child gets the same answer as for a child that does not exist", async () => {
  const mine = await newChild();
  await recordDose(context, { access: mine, dose: PENTA_1, today });
  const parentId = await newParent();
  const dose = { doseId: "bcg", date: "2030-01-01" };
  for (const childId of [mine.childId, randomUUID(), "1' OR '1'='1"]) {
    const access = { parentId, childId };
    const attempts = [
      () => readChild(context, access),
      () => planForChild(context, { access, today }),
      () => changeDetails(context, { access, details: BABY, today }),
      () => recordDose(context, { access, dose, today }),
      () => correctDose(context, { access, dose: PENTA_1, today }),
      () => removeDose(context, { access, doseId: "penta-1", today }),
    ];
    for (const attempt of attempts) await assert.rejects(attempt(), ChildNotFound);
  }
  assert.deepEqual(await givenOn(mine), { "penta-1": "2030-02-12" });
});

test("a parent who writes while the other parent writes waits, and then sees the new dose", async () => {
  const access = await newChild();
  const other = await database.pool.connect();
  try {
    await other.query("BEGIN");
    await other.query("SELECT 1 FROM child WHERE id = $1 FOR UPDATE", [access.childId]);
    await other.query("INSERT INTO given_dose (child_id, dose_id, given_on) VALUES ($1, 'penta-1', '2030-02-13')", [access.childId]);
    const refused = assert.rejects(recordDose(context, { access, dose: PENTA_1, today }), /penta-1 is recorded two times/);
    await waitUntilBlockedBy(other);
    await other.query("COMMIT");
    await refused;
  } finally {
    other.release();
  }
  assert.deepEqual(await givenOn(access), { "penta-1": "2030-02-13" });
});

async function waitUntilBlockedBy(holder: PoolClient): Promise<void> {
  const { rows: [session] } = await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const { rowCount } = await database.pool.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))", [session?.pid]);
    if (rowCount) return;
    await setTimeout(20);
  }
  throw new Error("Nothing waited for the other parent");
}
