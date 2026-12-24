import type { Pool } from "pg";
import { inTransaction } from "../database/transaction.ts";
import { listChildren, readChild } from "../record/child-records.ts";
import type { ChildRecord } from "../record/child-records.ts";
import { leaveChildIn } from "../record/family.ts";
import { checkPassword, forgetAttempts } from "./sign-in.ts";

export interface OwnData {
  exportedAt: Date;
  account: { email: string; createdAt: Date; consentVersion: string; consentedAt: Date };
  children: ChildRecord[];
}

interface ParentRow { email: string; created_at: Date; consent_version: string; consented_at: Date }

/** All that the app keeps about the parent and the linked children, without the hashes of secrets. */
export async function exportOwnData(pool: Pool, { parentId, now }: { parentId: string; now: Date }): Promise<OwnData> {
  const parent = await findParent(pool, parentId);
  const children: ChildRecord[] = [];
  for (const { id } of await listChildren({ pool }, parentId)) children.push(await readChild({ pool }, { parentId, childId: id }));
  return {
    exportedAt: now,
    account: { email: parent.email, createdAt: parent.created_at, consentVersion: parent.consent_version, consentedAt: parent.consented_at },
    children,
  };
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
    "SELECT email, created_at, consent_version, consented_at FROM parent WHERE id = $1",
    [parentId],
  );
  if (!parent) throw new Error("The signed-in parent does not exist");
  return parent;
}
