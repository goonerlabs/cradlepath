import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { inTransaction } from "../database/transaction.ts";
import { InvalidInput } from "../invalid-input.ts";
import { CONSENT } from "./consent.ts";
import { hashPassword, isPassword } from "./password.ts";
import { hashToken, newToken } from "./secret-token.ts";

export interface Session {
  /** The only copy. The database keeps a hash of it. */
  token: string;
  expiresAt: Date;
}

export class EmailInUse extends Error {
  constructor() {
    super("This email address has an account");
    this.name = "EmailInUse";
  }
}

/** The same answer for a wrong password and for an address with no account. */
export class WrongSignIn extends Error {
  constructor() {
    super("The email address or the password is wrong");
    this.name = "WrongSignIn";
  }
}

export class TooManyAttempts extends Error {
  constructor() {
    super(`Too many attempts. Try again in ${ATTEMPT_WINDOW_MINUTES} minutes`);
    this.name = "TooManyAttempts";
  }
}

const MAX_EMAIL = 254;
const SESSION_DAYS = 30;
const MAX_ATTEMPTS = 10;
export const ATTEMPT_WINDOW_MINUTES = 15;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

/** Checked when no account exists, so that this answer takes the same time as a wrong password. */
const unusedHash = hashPassword(newToken());

/** Makes an account. `consentVersion` is the version of the text that the parent saw and agreed to. */
export async function signUp(pool: Pool, input: { email: string; password: string; consentVersion: string; now: Date }): Promise<string> {
  const email = cleanEmail(input.email);
  if (input.consentVersion !== CONSENT.version) throw new InvalidInput(`consentVersion must be "${CONSENT.version}"`);
  const passwordHash = await hashPassword(input.password);
  const id = randomUUID();
  const { rowCount } = await pool.query(
    `INSERT INTO parent (id, email, password_hash, consent_version, consented_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING`,
    [id, email, passwordHash, input.consentVersion, input.now],
  );
  if (rowCount === 0) throw new EmailInUse();
  return id;
}

export async function signIn(pool: Pool, input: { email: string; password: string; now: Date }): Promise<Session> {
  const parentId = await checkPassword(pool, { ...input, email: cleanEmail(input.email) });
  return startSession(pool, { parentId, now: input.now });
}

/** Gives the parent of this address and password, or refuses. Each use counts as an attempt. */
export async function checkPassword(pool: Pool, { email, password, now }: { email: string; password: string; now: Date }): Promise<string> {
  await reserveAttempt(pool, { email, now });
  const { rows: [parent] } = await pool.query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM parent WHERE email = $1",
    [email],
  );
  const correct = await isPassword(password, parent?.password_hash ?? (await unusedHash));
  if (!parent || !correct) throw new WrongSignIn();

  await forgetAttempts(pool, email);
  return parent.id;
}

export async function forgetAttempts(pool: Pool, email: string): Promise<void> {
  await pool.query("DELETE FROM sign_in_attempt WHERE email_hash = $1", [hashEmail(email)]);
}

/** The parent of a session, or undefined when the token is wrong, old or signed out. */
export async function findSignedInParent(pool: Pool, { token, now }: { token: string; now: Date }): Promise<string | undefined> {
  const { rows: [session] } = await pool.query<{ parent_id: string }>(
    "SELECT parent_id FROM session WHERE token_hash = $1 AND expires_at > $2",
    [hashToken(token), now],
  );
  return session?.parent_id;
}

export async function signOut(pool: Pool, token: string): Promise<void> {
  await pool.query("DELETE FROM session WHERE token_hash = $1", [hashToken(token)]);
}

/**
 * Counts the attempt before the password check, so that many attempts at the same moment cannot pass the limit.
 * A refused attempt is not counted. If it were, a stranger could keep the parent out for ever.
 */
async function reserveAttempt(pool: Pool, { email, now }: { email: string; now: Date }): Promise<void> {
  const emailHash = hashEmail(email);
  const allowed = await inTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [emailHash.readBigInt64BE().toString()]);
    await client.query("DELETE FROM sign_in_attempt WHERE attempted_at <= $1", [new Date(now.getTime() - ATTEMPT_WINDOW_MINUTES * MS_PER_MINUTE)]);
    const { rowCount } = await client.query("SELECT 1 FROM sign_in_attempt WHERE email_hash = $1", [emailHash]);
    if ((rowCount ?? 0) >= MAX_ATTEMPTS) return false;
    await client.query("INSERT INTO sign_in_attempt (email_hash, attempted_at) VALUES ($1, $2)", [emailHash, now]);
    return true;
  });
  if (!allowed) throw new TooManyAttempts();
}

export async function startSession(pool: Pool, { parentId, now }: { parentId: string; now: Date }): Promise<Session> {
  const token = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * MS_PER_DAY);
  await pool.query("DELETE FROM session WHERE expires_at <= $1", [now]);
  await pool.query("INSERT INTO session (token_hash, parent_id, expires_at) VALUES ($1, $2, $3)", [hashToken(token), parentId, expiresAt]);
  return { token, expiresAt };
}

function cleanEmail(value: string): string {
  const email = value.trim().toLowerCase();
  // Only a check for a typing mistake. An email with a link is the real proof, and it comes later.
  if (email.length > MAX_EMAIL || !/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u.test(email)) throw new InvalidInput("email is not an email address");
  return email;
}

function hashEmail(email: string): Buffer {
  return createHash("sha256").update(email).digest();
}
