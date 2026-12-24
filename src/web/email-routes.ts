import type { FastifyInstance } from "fastify";
import { confirmEmail, resetPassword, sendConfirmLink, sendResetLink } from "../account/email-link.ts";
import { setReminderEmails } from "../account/own-data.ts";
import { cleanEmail } from "../account/sign-in.ts";
import type { EmailSettings } from "../email/sender.ts";
import { PASSWORD_ROUTE } from "./account-routes.ts";
import type { AppContext } from "./app.ts";
import { EmailOff } from "./errors.ts";

const text = { type: "string" };
const bodyOf = (properties: Record<string, object>): { schema: { body: object } } =>
  ({ schema: { body: { type: "object", additionalProperties: false, required: Object.keys(properties), properties } } });

function needEmail({ email }: AppContext): EmailSettings {
  if (!email) throw new EmailOff();
  return email;
}

/** The routes for a person who opens a link from an email, without a sign-in. */
export function addEmailLinkRoutes(app: FastifyInstance, context: AppContext): void {
  const { pool, now } = context;

  app.post<{ Body: { email: string } }>("/api/password-reset", { ...PASSWORD_ROUTE, ...bodyOf({ email: text }) }, async (request, reply) => {
    const email = needEmail(context);
    const address = cleanEmail(request.body.email);
    // Not waiting for it: the time of the answer would tell if the address has an account.
    sendResetLink({ pool, email, now: now() }, address).catch((error: Error) => request.log.error({ stack: error.stack }, "the reset link was not sent"));
    return reply.code(202).send({});
  });
  app.post<{ Body: { token: string; password: string } }>("/api/password-reset/finish", { ...PASSWORD_ROUTE, ...bodyOf({ token: text, password: text }) }, async (request, reply) => {
    await resetPassword(pool, { ...request.body, now: now() });
    return reply.code(204).send();
  });
  app.post<{ Body: { token: string } }>("/api/email-proof/finish", bodyOf({ token: text }), async (request, reply) => {
    await confirmEmail(pool, { token: request.body.token, now: now() });
    return reply.code(204).send();
  });
}

/** The routes for the signed-in parent. */
export function addEmailSettingRoutes(app: FastifyInstance, context: AppContext): void {
  const { pool, now } = context;

  app.post("/api/email-proof", async (request, reply) => {
    await sendConfirmLink({ pool, email: needEmail(context), now: now() }, request.parentId);
    return reply.code(202).send({});
  });
  app.put<{ Body: { reminderEmails: boolean } }>("/api/account/reminders", bodyOf({ reminderEmails: { type: "boolean" } }), async (request, reply) => {
    await setReminderEmails(pool, { parentId: request.parentId, reminderEmails: request.body.reminderEmails });
    return reply.code(204).send();
  });
}
