import type { Session } from "../account/sign-in.ts";

/** With the __Host- prefix a browser accepts the cookie only over HTTPS and only from this exact host. */
const NAME = "__Host-session";
/** Not readable by a script on the page, and not sent with a form or a request from another website. */
const ATTRIBUTES = "Path=/; Secure; HttpOnly; SameSite=Lax";

export function sessionCookie({ token, expiresAt }: Session): string {
  return `${NAME}=${token}; ${ATTRIBUTES}; Expires=${expiresAt.toUTCString()}`;
}

export function endedSessionCookie(): string {
  return `${NAME}=; ${ATTRIBUTES}; Max-Age=0`;
}

export function readSessionToken(cookieHeader: string | undefined): string | undefined {
  const pairs = (cookieHeader ?? "").split(";").map((pair) => pair.trim());
  return pairs.find((pair) => pair.startsWith(`${NAME}=`))?.slice(NAME.length + 1) || undefined;
}
