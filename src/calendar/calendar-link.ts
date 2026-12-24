import type { Pool } from "pg";
import { hashToken, newToken } from "../account/secret-token.ts";
import { readChild } from "../record/child-records.ts";
import type { Access } from "../record/child-records.ts";
import type { CalendarDate } from "../schedule/calendar-date.ts";
import { planDoses } from "../schedule/plan.ts";
import type { Schedule } from "../schedule/types.ts";
import { writeCalendar } from "./calendar-file.ts";

/** Makes a new link and stops the old one of this parent. The token cannot be shown again: the database has only its hash. */
export async function makeCalendarLink(pool: Pool, { access, now }: { access: Access; now: Date }): Promise<string> {
  await readChild({ pool }, access);
  const token = newToken();
  await pool.query(
    `INSERT INTO calendar_link (token_hash, child_id, parent_id, created_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (child_id, parent_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at`,
    [hashToken(token), access.childId, access.parentId, now],
  );
  return token;
}

export async function findCalendarLink(pool: Pool, access: Access): Promise<{ createdAt: Date } | undefined> {
  await readChild({ pool }, access);
  const { rows: [link] } = await pool.query<{ created_at: Date }>(
    "SELECT created_at FROM calendar_link WHERE child_id = $1 AND parent_id = $2",
    [access.childId, access.parentId],
  );
  return link && { createdAt: link.created_at };
}

export async function stopCalendarLink(pool: Pool, access: Access): Promise<void> {
  await readChild({ pool }, access);
  await pool.query("DELETE FROM calendar_link WHERE child_id = $1 AND parent_id = $2", [access.childId, access.parentId]);
}

/** The calendar file for a link, made new each time, or undefined when the link is wrong or stopped. */
export async function openCalendarLink(
  { pool, schedule }: { pool: Pool; schedule: Schedule },
  { token, today, now }: { token: string; today: CalendarDate; now: Date },
): Promise<string | undefined> {
  const { rows: [link] } = await pool.query<{ child_id: string; parent_id: string }>(
    "SELECT child_id, parent_id FROM calendar_link WHERE token_hash = $1",
    [hashToken(token)],
  );
  if (!link) return undefined;
  const child = await readChild({ pool }, { childId: link.child_id, parentId: link.parent_id });
  const plan = planDoses({ schedule, today, child });
  return writeCalendar({ plan, today, calendarId: child.id, childLabel: child.label, generatedAt: now });
}
