import type { Pool, PoolClient } from "pg";
import { hashToken, newToken } from "../account/secret-token.ts";
import { inTransaction } from "../database/transaction.ts";
import { loadChild, readChild } from "./child-records.ts";
import type { Access } from "./child-records.ts";

const INVITATION_DAYS = 7;
const MS_PER_DAY = 86_400_000;

export interface Invitation {
  /** The only copy. The parent gives it to the other parent. */
  token: string;
  expiresAt: Date;
}

/** The same answer for an invitation that is wrong, used, replaced or too old. */
export class InvitationNotFound extends Error {
  constructor() {
    super("This invitation is wrong, used or too old. Ask for a new one");
    this.name = "InvitationNotFound";
  }
}

/** Makes an invitation for one person. A new one replaces the old one of this parent. */
export async function inviteParent(pool: Pool, { access, now }: { access: Access; now: Date }): Promise<Invitation> {
  await readChild({ pool }, access);
  const token = newToken();
  const expiresAt = new Date(now.getTime() + INVITATION_DAYS * MS_PER_DAY);
  await pool.query(
    `INSERT INTO invitation (token_hash, child_id, invited_by, expires_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (child_id, invited_by) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at`,
    [hashToken(token), access.childId, access.parentId, expiresAt],
  );
  return { token, expiresAt };
}

/** Links the signed-in parent to the child of the invitation. An invitation works one time. */
export async function acceptInvitation(pool: Pool, { token, parentId, now }: { token: string; parentId: string; now: Date }): Promise<{ childId: string }> {
  return inTransaction(pool, async (client) => {
    const { rows: [used] } = await client.query<{ child_id: string }>(
      "DELETE FROM invitation WHERE token_hash = $1 AND expires_at > $2 RETURNING child_id",
      [hashToken(token), now],
    );
    if (!used) throw new InvitationNotFound();
    await client.query("INSERT INTO child_parent (child_id, parent_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [used.child_id, parentId]);
    return { childId: used.child_id };
  });
}

/** Removes the child for this parent. The record itself is deleted when no other parent is linked to it. */
export async function leaveChild(pool: Pool, access: Access): Promise<{ recordDeleted: boolean }> {
  return inTransaction(pool, (client) => leaveChildIn(client, access));
}

/** The same, as a part of a larger transaction. */
export async function leaveChildIn(client: PoolClient, access: Access): Promise<{ recordDeleted: boolean }> {
  // The lock makes two parents who leave at the same moment take turns, so that the last one deletes the record.
  await loadChild(client, access, "to change");
  await client.query("DELETE FROM child_parent WHERE child_id = $1 AND parent_id = $2", [access.childId, access.parentId]);
  const { rowCount } = await client.query(
    "DELETE FROM child WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM child_parent WHERE child_id = $1)",
    [access.childId],
  );
  return { recordDeleted: rowCount === 1 };
}
