import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { inTransaction } from "../database/transaction.ts";
import type { EmailSettings } from "../email/sender.ts";
import { readChild } from "../record/child-records.ts";
import type { Access } from "../record/child-records.ts";
import { daysBetween } from "../schedule/calendar-date.ts";
import type { CalendarDate } from "../schedule/calendar-date.ts";
import { clinicDay, clinicHour } from "../schedule/clinic-time.ts";
import { planDoses } from "../schedule/plan.ts";
import type { Plan, Schedule } from "../schedule/types.ts";

export interface ReminderContext {
  pool: Pool;
  schedule: Schedule;
  email: EmailSettings;
  now: Date;
  /** One reminder that fails must not stop the others, so the errors come out here. */
  onError: (error: Error) => void;
}

export interface Reminder {
  kind: "soon" | "due" | "late";
  visitDate: CalendarDate;
}

interface Recipient { parent_id: string; child_id: string; email: string }

const DAYS_BEFORE = 3;
/** Nobody wants an email about a clinic at night. */
const FIRST_HOUR = 7;
const LAST_HOUR = 20;
const SHOWN_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * The most important reminder for today. A visit gets one email three days before, one when it is due and one when it is
 * late. A vaccine that becomes late after that has a newer date, so it gets its own email.
 */
export function chooseReminder(plan: Plan, today: CalendarDate): Reminder | undefined {
  for (const kind of ["due", "late"] as const) {
    const dates = plan.doses.flatMap((dose) => (dose.status === kind && dose.date ? [dose.date] : []));
    const newest = dates.sort().at(-1);
    if (newest) return { kind, visitDate: newest };
  }
  const { nextVisit } = plan;
  if (nextVisit && daysBetween(today, nextVisit.date) <= DAYS_BEFORE) return { kind: "soon", visitDate: nextVisit.date };
  return undefined;
}

/** Sends each reminder that is needed now and that did not go out before. It is safe to run it often, and on two servers. */
export async function sendReminders(context: ReminderContext): Promise<number> {
  const hour = clinicHour(context.now);
  if (hour < FIRST_HOUR || hour >= LAST_HOUR) return 0;
  const { rows } = await context.pool.query<Recipient>(
    `SELECT parent_id, child_id, email FROM child_parent JOIN parent ON parent.id = parent_id
     WHERE email_confirmed_at IS NOT NULL AND reminder_emails ORDER BY child_id, parent_id`,
  );
  let sent = 0;
  for (const recipient of rows) {
    try {
      if (await remind(context, recipient)) sent += 1;
    } catch (error) {
      context.onError(error as Error);
    }
  }
  return sent;
}

async function remind({ pool, schedule, email, now }: ReminderContext, recipient: Recipient): Promise<boolean> {
  const access: Access = { parentId: recipient.parent_id, childId: recipient.child_id };
  const today = clinicDay(now);
  const child = await readChild({ pool }, access);
  const reminder = chooseReminder(planDoses({ child, schedule, today }), today);
  if (!reminder) return false;

  return inTransaction(pool, async (client) => {
    const { rowCount } = await client.query(
      `INSERT INTO reminder (parent_id, child_id, kind, visit_date, sent_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING`,
      [access.parentId, access.childId, reminder.kind, reminder.visitDate, now],
    );
    if (rowCount === 0) return false;
    // When this fails, the row goes away too and the next run tries again. The key stays the same, so an email that
    // did arrive does not go out a second time.
    await email.send({ to: recipient.email, key: keyOf(access, reminder), ...writeReminder(reminder, child.label, email.websiteUrl) });
    return true;
  });
}

/** The vaccine names stay on the website, and the subject has no name, because it can show on a locked phone. */
export function writeReminder({ kind, visitDate }: Reminder, childLabel: string, websiteUrl: string): { subject: string; text: string } {
  const date = SHOWN_DATE.format(new Date(`${visitDate}T00:00:00Z`));
  const { subject, first } = {
    soon: { subject: `Clinic visit on ${date}`, first: `The next clinic visit of ${childLabel} is on ${date}.` },
    due: { subject: "A clinic visit is due now", first: `${childLabel} can get the next vaccines now. The visit is due since ${date}.` },
    late: { subject: "A clinic visit is late", first: `${childLabel} has vaccines that are late. Go to the clinic as soon as you can. A late vaccine still helps.` },
  }[kind];
  return {
    subject,
    text: [
      first,
      "Take the paper card with you. If the clinic gave the vaccines already, copy them from the card, so that the next date is right.",
      `See which vaccines: ${websiteUrl}/`,
      "CradlePath is not medical advice. The card and the health worker are always right.",
      `You can stop these emails here: ${websiteUrl}/#/account`,
    ].join("\n\n"),
  };
}

function keyOf({ parentId, childId }: Access, { kind, visitDate }: Reminder): string {
  return createHash("sha256").update([parentId, childId, kind, visitDate].join("/")).digest("hex");
}
