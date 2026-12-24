import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { confirmEmail, LinkNotFound, resetPassword, sendConfirmLink, sendResetLink } from "../../src/account/email-link.ts";
import { CONSENT } from "../../src/account/consent.ts";
import { exportOwnData, setReminderEmails } from "../../src/account/own-data.ts";
import { findSignedInParent, signIn, signUp, WrongSignIn } from "../../src/account/sign-in.ts";
import { migrate } from "../../src/database/migrate.ts";
import type { Email, EmailSettings } from "../../src/email/sender.ts";
import { addChild, recordDose } from "../../src/record/child-records.ts";
import { sendReminders } from "../../src/reminder/reminders.ts";
import { loadNigeriaSchedule } from "../../src/schedule/load.ts";
import { openTestDatabase } from "./test-database.ts";
import type { TestDatabase } from "./test-database.ts";

// All children in these tests are invented.
const PASSWORD = "correct horse 1";
const NEW_PASSWORD = "another horse 2";
const NOW = new Date("2030-02-12T08:00:00Z");
const schedule = loadNigeriaSchedule();

let database: TestDatabase;
let outbox: Email[] = [];
let failWith: Error | undefined;
const email: EmailSettings = {
  websiteUrl: "https://example.com",
  send: async (message) => {
    if (failWith) throw failWith;
    outbox.push(message);
  },
};

before(async () => {
  database = await openTestDatabase();
  await migrate(database.pool);
});
beforeEach(async () => {
  await database.pool.query("DELETE FROM child");
  outbox = [];
  failWith = undefined;
});
after(() => database?.close());

const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);
const links = (now = NOW) => ({ pool: database.pool, email, now });
const tokenIn = (message: Email | undefined): string => /#\/\w+\/([\w-]+)/.exec(message?.text ?? "")?.[1] ?? "";

async function newParent(): Promise<{ parentId: string; address: string }> {
  const address = `${randomUUID()}@example.com`;
  return { address, parentId: await signUp(database.pool, { email: address, password: PASSWORD, consentVersion: CONSENT.version, now: NOW }) };
}

/** A confirmed parent with a child who is 6 weeks old at NOW and has the birth doses. */
async function parentWithChild(): Promise<{ parentId: string; childId: string; address: string }> {
  const parent = await newParent();
  await database.pool.query("UPDATE parent SET email_confirmed_at = $2 WHERE id = $1", [parent.parentId, NOW]);
  const context = { pool: database.pool, schedule };
  const childId = await addChild(context, { parentId: parent.parentId, details: { label: "Baby A", birthDate: "2030-01-01" }, today: "2030-01-01" });
  for (const doseId of ["bcg", "hepb-0", "opv-0"]) {
    await recordDose(context, { access: { parentId: parent.parentId, childId }, dose: { doseId, date: "2030-01-01" }, today: "2030-01-01" });
  }
  return { ...parent, childId };
}

function remind(now = NOW, errors: Error[] = []): Promise<number> {
  return sendReminders({ pool: database.pool, schedule, email, now, onError: (error) => errors.push(error) });
}

test("the link in the email confirms the address, one time", async () => {
  const { parentId, address } = await newParent();
  await sendConfirmLink(links(), parentId);
  assert.equal(outbox[0]?.to, address);
  const token = tokenIn(outbox[0]);
  await assert.rejects(resetPassword(database.pool, { token, password: NEW_PASSWORD, now: NOW }), LinkNotFound);
  await confirmEmail(database.pool, { token, now: NOW });
  assert.deepEqual((await exportOwnData(database.pool, { parentId, now: NOW })).account.emailConfirmedAt, NOW);
  await assert.rejects(confirmEmail(database.pool, { token, now: NOW }), LinkNotFound);
  await sendConfirmLink(links(later(10)), parentId);
  assert.equal(outbox.length, 1, "a confirmed address gets no new link");
});

test("a reset sets the password, ends all sessions and works one time", async () => {
  const { address } = await newParent();
  const session = await signIn(database.pool, { email: address, password: PASSWORD, now: NOW });
  await sendResetLink(links(), address.toUpperCase());
  const token = tokenIn(outbox[0]);
  await assert.rejects(resetPassword(database.pool, { token, password: "short", now: NOW }), /at least 12/);
  await assert.rejects(confirmEmail(database.pool, { token, now: NOW }), LinkNotFound);

  await resetPassword(database.pool, { token, password: NEW_PASSWORD, now: later(59) });
  assert.equal(await findSignedInParent(database.pool, { token: session.token, now: NOW }), undefined);
  await assert.rejects(signIn(database.pool, { email: address, password: PASSWORD, now: NOW }), WrongSignIn);
  await signIn(database.pool, { email: address, password: NEW_PASSWORD, now: NOW });
  await assert.rejects(resetPassword(database.pool, { token, password: NEW_PASSWORD, now: NOW }), LinkNotFound);
});

test("an old link does not work, and a new one stops the one before it", async () => {
  const { address } = await newParent();
  await sendResetLink(links(), address);
  await assert.rejects(resetPassword(database.pool, { token: tokenIn(outbox[0]), password: NEW_PASSWORD, now: later(60) }), LinkNotFound);
  await sendResetLink(links(later(5)), address);
  await assert.rejects(resetPassword(database.pool, { token: tokenIn(outbox[0]), password: NEW_PASSWORD, now: later(5) }), LinkNotFound);
  await resetPassword(database.pool, { token: tokenIn(outbox[1]), password: NEW_PASSWORD, now: later(5) });
});

test("an address gets one link in 5 minutes, an unknown one gets none, and a failed email can be asked again at once", async () => {
  const { address } = await newParent();
  await sendResetLink(links(), "nobody@example.com");
  failWith = new Error("The email service answered 500");
  await assert.rejects(sendResetLink(links(), address), /500/);
  failWith = undefined;
  assert.equal(outbox.length, 0);
  await sendResetLink(links(), address);
  await sendResetLink(links(later(4)), address);
  assert.equal(outbox.length, 1);
});

test("a due visit sends one reminder, also when two servers run at the same moment", async () => {
  const { parentId, childId, address } = await parentWithChild();
  const counts = await Promise.all([remind(), remind()]);
  assert.deepEqual(counts.sort(), [0, 1]);
  assert.equal(await remind(later(60)), 0);
  assert.deepEqual(outbox.map((message) => [message.to, message.subject]), [[address, "A clinic visit is due now"]]);
  const { reminders } = await exportOwnData(database.pool, { parentId, now: NOW });
  assert.deepEqual(reminders, [{ childId, kind: "due", visitDate: "2030-02-12", sentAt: NOW }]);
});

test("a reminder that failed is tried again with the same key, and the others still go out", async () => {
  await parentWithChild();
  const errors: Error[] = [];
  const keys: string[] = [];
  const failing: EmailSettings = { ...email, send: async ({ key }) => { keys.push(key); throw new Error("The email service answered 500"); } };
  await sendReminders({ pool: database.pool, schedule, email: failing, now: NOW, onError: (error) => errors.push(error) });
  assert.equal(errors.length, 1);
  await parentWithChild();
  assert.equal(await remind(), 2);
  assert.ok(outbox.some((message) => message.key === keys[0]));
  assert.equal(new Set(outbox.map((message) => message.key)).size, 2);
});

test("no reminder goes out at night, to an address without proof, or to a parent who stopped them", async () => {
  const { parentId } = await parentWithChild();
  assert.equal(await remind(new Date("2030-02-12T05:59:00Z")), 0);
  assert.equal(await remind(new Date("2030-02-12T19:00:00Z")), 0);
  await setReminderEmails(database.pool, { parentId, reminderEmails: false });
  assert.equal(await remind(), 0);
  await setReminderEmails(database.pool, { parentId, reminderEmails: true });
  await database.pool.query("UPDATE parent SET email_confirmed_at = NULL WHERE id = $1", [parentId]);
  assert.equal(await remind(), 0);
  await database.pool.query("UPDATE parent SET email_confirmed_at = $2 WHERE id = $1", [parentId, NOW]);
  assert.equal(await remind(), 1);
});

test("a visit that is not near sends nothing", async () => {
  await parentWithChild();
  assert.equal(await remind(new Date("2030-02-08T08:00:00Z")), 0);
});
