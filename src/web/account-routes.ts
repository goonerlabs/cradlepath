import type { FastifyInstance } from "fastify";
import { CONSENT } from "../account/consent.ts";
import { sendConfirmLink } from "../account/email-link.ts";
import { signIn, signOut, signUp, startSession } from "../account/sign-in.ts";
import type { AppContext } from "./app.ts";
import { endedSessionCookie, readSessionToken, sessionCookie } from "./session-cookie.ts";

/** A password check is slow on purpose, so one address can ask for only a few each minute. */
export const PASSWORD_ROUTE = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

const text = { type: "string" };
const signInBody = { type: "object", additionalProperties: false, required: ["email", "password"], properties: { email: text, password: text } };
const signUpBody = {
  ...signInBody,
  required: ["email", "password", "consentVersion"],
  properties: { ...signInBody.properties, consentVersion: text },
};

interface SignInBody { email: string; password: string }

export function addAccountRoutes(app: FastifyInstance, { pool, now, email }: AppContext): void {
  app.get("/api/consent", async () => CONSENT);

  app.post<{ Body: SignInBody & { consentVersion: string } }>("/api/account", { ...PASSWORD_ROUTE, schema: { body: signUpBody } }, async (request, reply) => {
    const parentId = await signUp(pool, { ...request.body, now: now() });
    const session = await startSession(pool, { parentId, now: now() });
    // The account works without the email, so a slow or broken email service does not stop the sign-up.
    if (email) sendConfirmLink({ pool, email, now: now() }, parentId).catch((error: Error) => request.log.error({ stack: error.stack }, "the confirm link was not sent"));
    return reply.code(201).header("set-cookie", sessionCookie(session)).send({ expiresAt: session.expiresAt });
  });

  app.post<{ Body: SignInBody }>("/api/session", { ...PASSWORD_ROUTE, schema: { body: signInBody } }, async (request, reply) => {
    const session = await signIn(pool, { ...request.body, now: now() });
    return reply.code(201).header("set-cookie", sessionCookie(session)).send({ expiresAt: session.expiresAt });
  });

  app.delete("/api/session", async (request, reply) => {
    const token = readSessionToken(request.headers.cookie);
    if (token) await signOut(pool, token);
    return reply.code(204).header("set-cookie", endedSessionCookie()).send();
  });
}
