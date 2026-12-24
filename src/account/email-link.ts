import type { Pool } from "pg";
import { inTransaction } from "../database/transaction.ts";
import type { EmailSettings } from "../email/sender.ts";
import { hashPassword } from "./password.ts";
import { hashToken, newToken } from "./secret-token.ts";
import { cleanEmail, forgetAttempts } from "./sign-in.ts";

type Purpose = "confirm" | "reset";
interface LinkContext { pool: Pool; email: EmailSettings; now: Date }

export class LinkNotFound extends Error {
  constructor() {
    super("This link does not work any more. Ask for a new one");
    this.name = "LinkNotFound";
  }
}

const MS_PER_MINUTE = 60_000;
/** A stranger can ask for these emails too, so one address gets only one of a kind in this time. */
const MINUTES_BETWEEN = 5;
const VALID_MINUTES = { confirm: 3 * 24 * 60, reset: 60 };

const MESSAGES = {
  confirm: {
    subject: "Confirm your email address for CradlePath",
    text: (link: string) => `Open this link to confirm your email address. After that, CradlePath can send you reminders.\n\n${link}\n\nThe link works for 3 days. If you did not make an account, do nothing.`,
  },
  reset: {
    subject: "Choose a new password for CradlePath",
    text: (link: string) => `Open this link to choose a new password.\n\n${link}\n\nThe link works for 1 hour. If you did not ask for it, do nothing. Your password stays the same.`,
  },
};

/** Sends the link that proves the address, unless it is proven already. */
export async function sendConfirmLink(context: LinkContext, parentId: string): Promise<void> {
  const { rows: [parent] } = await context.pool.query<{ email: string }>(
    "SELECT email FROM parent WHERE id = $1 AND email_confirmed_at IS NULL", [parentId]);
  if (parent) await sendLink(context, { parentId, to: parent.email, purpose: "confirm" });
}

/** Sends nothing when the address has no account. The visitor must not find that out. */
export async function sendResetLink(context: LinkContext, address: string): Promise<void> {
  const { rows: [parent] } = await context.pool.query<{ id: string; email: string }>(
    "SELECT id, email FROM parent WHERE email = $1", [cleanEmail(address)]);
  if (parent) await sendLink(context, { parentId: parent.id, to: parent.email, purpose: "reset" });
}

async function sendLink({ pool, email, now }: LinkContext, { parentId, to, purpose }: { parentId: string; to: string; purpose: Purpose }): Promise<void> {
  const token = newToken();
  const { rowCount } = await pool.query(
    `INSERT INTO email_link (token_hash, parent_id, purpose, created_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (parent_id, purpose) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at
     WHERE email_link.created_at <= $5`,
    [hashToken(token), parentId, purpose, now, minutesBefore(now, MINUTES_BETWEEN)],
  );
  if (rowCount === 0) return;
  const { subject, text } = MESSAGES[purpose];
  try {
    // The secret is after the #, so a browser does not send it to a server and it is in no log.
    await email.send({ to, subject, text: text(`${email.websiteUrl}/#/${purpose}/${token}`), key: hashToken(token).toString("hex") });
  } catch (error) {
    // Without the link, the parent can ask again at once.
    await pool.query("DELETE FROM email_link WHERE token_hash = $1", [hashToken(token)]);
    throw error;
  }
}

export async function confirmEmail(pool: Pool, { token, now }: { token: string; now: Date }): Promise<void> {
  const { rowCount } = await pool.query(
    `WITH link AS (DELETE FROM email_link WHERE token_hash = $1 AND purpose = 'confirm' AND created_at > $2 RETURNING parent_id)
     UPDATE parent SET email_confirmed_at = $3 FROM link WHERE id = link.parent_id`,
    [hashToken(token), minutesBefore(now, VALID_MINUTES.confirm), now],
  );
  if (rowCount === 0) throw new LinkNotFound();
}

/** Sets the password and ends all sessions, because another person can know the old password. The link also proves the address. */
export async function resetPassword(pool: Pool, { token, password, now }: { token: string; password: string; now: Date }): Promise<void> {
  const passwordHash = await hashPassword(password);
  const email = await inTransaction(pool, async (client) => {
    const { rows: [parent] } = await client.query<{ id: string; email: string }>(
      `WITH link AS (DELETE FROM email_link WHERE token_hash = $1 AND purpose = 'reset' AND created_at > $2 RETURNING parent_id)
       UPDATE parent SET password_hash = $3, email_confirmed_at = coalesce(email_confirmed_at, $4) FROM link WHERE id = link.parent_id
       RETURNING id, email`,
      [hashToken(token), minutesBefore(now, VALID_MINUTES.reset), passwordHash, now],
    );
    if (!parent) throw new LinkNotFound();
    await client.query("DELETE FROM session WHERE parent_id = $1", [parent.id]);
    return parent.email;
  });
  await forgetAttempts(pool, email);
}

function minutesBefore(now: Date, minutes: number): Date {
  return new Date(now.getTime() - minutes * MS_PER_MINUTE);
}
