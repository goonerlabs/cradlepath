import type { Pool } from "pg";
import { inTransaction } from "../database/transaction.ts";
import { listPhotos, readPhoto } from "../record/card-photos.ts";
import { listChildren, readChild } from "../record/child-records.ts";
import type { Access, ChildRecord } from "../record/child-records.ts";
import { leaveChildIn } from "../record/family.ts";
import { checkPassword, forgetAttempts } from "./sign-in.ts";

export interface OwnData {
  exportedAt: Date;
  account: { email: string; createdAt: Date; consentVersion: string; consentedAt: Date; emailConfirmedAt: Date | null; reminderEmails: boolean };
  children: (ChildRecord & { photos: { addedAt: Date; jpegBase64: string }[] })[];
  reminders: { childId: string; kind: string; visitDate: string; sentAt: Date }[];
}

interface ParentRow { email: string; created_at: Date; consent_version: string; consented_at: Date; email_confirmed_at: Date | null; reminder_emails: boolean }

/** All that the app keeps about the parent and the linked children, without the hashes of secrets. */
export async function exportOwnData(pool: Pool, { parentId, now }: { parentId: string; now: Date }): Promise<OwnData> {
  const parent = await findParent(pool, parentId);
  const children: OwnData["children"] = [];
  for (const { id } of await listChildren({ pool }, parentId)) {
    const access = { parentId, childId: id };
    children.push({ ...(await readChild({ pool }, access)), photos: await exportPhotos(pool, access) });
  }
  const { rows: reminders } = await pool.query<OwnData["reminders"][number]>(
    `SELECT child_id AS "childId", kind, to_char(visit_date, 'YYYY-MM-DD') AS "visitDate", sent_at AS "sentAt"
     FROM reminder WHERE parent_id = $1 ORDER BY sent_at`,
    [parentId],
  );
  return {
    exportedAt: now,
    account: {
      email: parent.email, createdAt: parent.created_at, consentVersion: parent.consent_version, consentedAt: parent.consented_at,
      emailConfirmedAt: parent.email_confirmed_at, reminderEmails: parent.reminder_emails,
    },
    children,
    reminders,
  };
}

async function exportPhotos(pool: Pool, access: Access): Promise<OwnData["children"][number]["photos"]> {
  const photos = [];
  for (const { id, addedAt } of await listPhotos(pool, access)) {
    photos.push({ addedAt, jpegBase64: (await readPhoto(pool, { access, photoId: id })).toString("base64") });
  }
  return photos;
}

export async function setReminderEmails(pool: Pool, { parentId, reminderEmails }: { parentId: string; reminderEmails: boolean }): Promise<void> {
  await pool.query("UPDATE parent SET reminder_emails = $2 WHERE id = $1", [parentId, reminderEmails]);
}

/** Deletes the account and each child record that no other parent uses. It asks for the password, because nobody can undo it. */
export async function deleteAccount(pool: Pool, { parentId, password, now }: { parentId: string; password: string; now: Date }): Promise<void> {
  const { email } = await findParent(pool, parentId);
  await checkPassword(pool, { email, password, now });
  await inTransaction(pool, async (client) => {
    // While this lock is there, the parent cannot accept an invitation. Without it, a child could stay with no parent.
    await client.query("SELECT 1 FROM parent WHERE id = $1 FOR UPDATE", [parentId]);
    const { rows } = await client.query<{ child_id: string }>("SELECT child_id FROM child_parent WHERE parent_id = $1 ORDER BY child_id", [parentId]);
    for (const { child_id: childId } of rows) await leaveChildIn(client, { parentId, childId });
    await client.query("DELETE FROM parent WHERE id = $1", [parentId]);
  });
  await forgetAttempts(pool, email);
}

async function findParent(pool: Pool, parentId: string): Promise<ParentRow> {
  const { rows: [parent] } = await pool.query<ParentRow>(
    "SELECT email, created_at, consent_version, consented_at, email_confirmed_at, reminder_emails FROM parent WHERE id = $1",
    [parentId],
  );
  if (!parent) throw new Error("The signed-in parent does not exist");
  return parent;
}
