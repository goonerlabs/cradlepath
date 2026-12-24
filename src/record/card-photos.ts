import type { Pool } from "pg";
import { inTransaction } from "../database/transaction.ts";
import { InvalidInput } from "../invalid-input.ts";
import { loadChild, readChild } from "./child-records.ts";
import type { Access } from "./child-records.ts";
import { checkPictureOnly } from "./jpeg.ts";

/** Enough for each page of the paper card, front and back. */
export const MAX_PHOTOS = 6;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export interface CardPhoto {
  id: string;
  addedAt: Date;
}

export class PhotoNotFound extends Error {
  constructor() {
    super("Photo not found");
    this.name = "PhotoNotFound";
  }
}

export async function addPhoto(pool: Pool, { access, content, now }: { access: Access; content: Buffer; now: Date }): Promise<{ id: string }> {
  checkPictureOnly(content);
  return inTransaction(pool, async (client) => {
    // The lock on the child makes two uploads take turns, so that the count is correct.
    await loadChild(client, access, "to change");
    const { rows: [photo] } = await client.query<{ id: string }>(
      `INSERT INTO card_photo (child_id, content, added_at)
       SELECT $1, $2, $3 WHERE (SELECT count(*) FROM card_photo WHERE child_id = $1) < $4 RETURNING id`,
      [access.childId, content, now, MAX_PHOTOS],
    );
    if (!photo) throw new InvalidInput(`A child can have ${MAX_PHOTOS} photos. Remove one first`);
    return photo;
  });
}

export async function listPhotos(pool: Pool, access: Access): Promise<CardPhoto[]> {
  await readChild({ pool }, access);
  const { rows } = await pool.query<CardPhoto>('SELECT id, added_at AS "addedAt" FROM card_photo WHERE child_id = $1 ORDER BY added_at, id', [access.childId]);
  return rows;
}

export async function readPhoto(pool: Pool, { access, photoId }: { access: Access; photoId: string }): Promise<Buffer> {
  await readChild({ pool }, access);
  // As text, because an id that is not a UUID is only a photo that does not exist.
  const { rows: [photo] } = await pool.query<{ content: Buffer }>("SELECT content FROM card_photo WHERE child_id = $1 AND id::text = $2", [access.childId, photoId]);
  if (!photo) throw new PhotoNotFound();
  return photo.content;
}

export async function removePhoto(pool: Pool, { access, photoId }: { access: Access; photoId: string }): Promise<void> {
  await readChild({ pool }, access);
  const { rowCount } = await pool.query("DELETE FROM card_photo WHERE child_id = $1 AND id::text = $2", [access.childId, photoId]);
  if (rowCount === 0) throw new PhotoNotFound();
}
