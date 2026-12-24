import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { CONSENT } from "../../src/account/consent.ts";
import { EmailInUse, findSignedInParent, signIn, signOut, signUp, TooManyAttempts, WrongSignIn } from "../../src/account/sign-in.ts";
import { migrate } from "../../src/database/migrate.ts";
import { openTestDatabase } from "./test-database.ts";
import type { TestDatabase } from "./test-database.ts";

const NOW = new Date("2030-03-01T08:00:00Z");
const PASSWORD = "correct horse 1";

let database: TestDatabase;
before(async () => {
  database = await openTestDatabase();
  await migrate(database.pool);
});
after(() => database?.close());

const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);
const newAccount = (email: string): Promise<string> => signUp(database.pool, { email, password: PASSWORD, consentVersion: CONSENT.version, now: NOW });
const attempt = (email: string, password: string, now = NOW) => signIn(database.pool, { email, password, now });

test("a parent signs up, signs in and signs out", async () => {
  const parentId = await newAccount(" Ada@Example.com ");
  const { token, expiresAt } = await attempt("ada@example.COM", PASSWORD);
  assert.equal(expiresAt.toISOString(), "2030-03-31T08:00:00.000Z");
  assert.equal(await findSignedInParent(database.pool, { token, now: NOW }), parentId);

  const other = await attempt("ada@example.com", PASSWORD);
  await signOut(database.pool, token);
  assert.equal(await findSignedInParent(database.pool, { token, now: NOW }), undefined);
  assert.equal(await findSignedInParent(database.pool, { token: other.token, now: NOW }), parentId);
});

test("a session stops at its end, and a wrong token has no parent", async () => {
  await newAccount("end@example.com");
  const { token, expiresAt } = await attempt("end@example.com", PASSWORD);
  assert.ok(await findSignedInParent(database.pool, { token, now: new Date(expiresAt.getTime() - 1) }));
  assert.equal(await findSignedInParent(database.pool, { token, now: expiresAt }), undefined);
  assert.equal(await findSignedInParent(database.pool, { token: "", now: NOW }), undefined);
});

test("the database has no password and no token that a reader can use", async () => {
  await newAccount("secret@example.com");
  const { token } = await attempt("secret@example.com", PASSWORD);
  const { rows } = await database.pool.query(
    "SELECT parent::text AS parent, encode(token_hash, 'escape') AS hash FROM parent JOIN session ON parent_id = parent.id WHERE email = 'secret@example.com'",
  );
  assert.equal(rows.length, 1);
  assert.equal(JSON.stringify(rows).includes(PASSWORD), false);
  assert.equal(JSON.stringify(rows).includes(token), false);
  assert.equal(await findSignedInParent(database.pool, { token: rows[0].hash, now: NOW }), undefined);
});

test("one address has one account, also when two sign-ups come together", async () => {
  const results = await Promise.allSettled([newAccount("one@example.com"), newAccount("ONE@example.com")]);
  const refused = results.filter((result) => result.status === "rejected");
  assert.equal(refused.length, 1);
  assert.ok(refused[0]?.reason instanceof EmailInUse);
});

test("a sign-up without the current consent, an address or a good password is refused", async () => {
  const good = { email: "new@example.com", password: PASSWORD, consentVersion: CONSENT.version, now: NOW };
  await assert.rejects(signUp(database.pool, { ...good, consentVersion: "" }), /consentVersion must be/);
  await assert.rejects(signUp(database.pool, { ...good, password: "short" }), /at least 12/);
  for (const email of ["", "new", "new@example", "a b@example.com", "a@b@example.com", `${"a".repeat(250)}@example.com`]) {
    await assert.rejects(signUp(database.pool, { ...good, email }), /not an email address/);
  }
  const { rows } = await database.pool.query("SELECT 1 FROM parent WHERE email LIKE '%new%'");
  assert.equal(rows.length, 0);
});

test("a wrong password and an unknown address get the same answer", async () => {
  await newAccount("known@example.com");
  await assert.rejects(attempt("known@example.com", "wrong horse 11"), WrongSignIn);
  await assert.rejects(attempt("unknown@example.com", PASSWORD), WrongSignIn);
});

test("after 10 wrong attempts the correct password waits 15 minutes, and refused attempts do not make it longer", async () => {
  await newAccount("limit@example.com");
  // All at the same moment, because that is how a program tries to pass a limit.
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => attempt("limit@example.com", "wrong horse 11")));
  const refusedWith = (type: typeof WrongSignIn | typeof TooManyAttempts) =>
    results.filter((result) => result.status === "rejected" && result.reason instanceof type).length;
  assert.deepEqual([refusedWith(WrongSignIn), refusedWith(TooManyAttempts)], [10, 2]);

  for (let count = 0; count < 10; count++) await assert.rejects(attempt("limit@example.com", PASSWORD, later(14)), TooManyAttempts);
  assert.ok((await attempt("limit@example.com", PASSWORD, later(15))).token);
});

test("a correct sign-in clears the count of that address only", async () => {
  await newAccount("clear@example.com");
  for (let count = 0; count < 9; count++) await assert.rejects(attempt("clear@example.com", "wrong horse 11"), WrongSignIn);
  await assert.rejects(attempt("nobody@example.com", PASSWORD), WrongSignIn);
  await attempt("clear@example.com", PASSWORD);
  await assert.rejects(attempt("clear@example.com", "wrong horse 11"), WrongSignIn);
  const { rows } = await database.pool.query("SELECT 1 FROM sign_in_attempt WHERE email_hash = sha256('nobody@example.com')");
  assert.equal(rows.length, 1);
});
