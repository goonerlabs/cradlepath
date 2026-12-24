export interface Email {
  to: string;
  subject: string;
  text: string;
  /** The same key for each try of the same email, so that the service sends it one time. */
  key: string;
}

/** Fails when the service did not take the email. The caller can then try again with the same key. */
export type SendEmail = (email: Email) => Promise<void>;

export interface EmailSettings {
  send: SendEmail;
  /** The address of the website, for the links in the emails. Never from a request, because a visitor can change that. */
  websiteUrl: string;
}

const RESEND = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;

/** No settings means no emails. A part of the settings is a mistake, and it stops the app. */
export function readEmailSettings(env: NodeJS.ProcessEnv): EmailSettings | undefined {
  const { RESEND_API_KEY: apiKey, EMAIL_FROM: from, WEBSITE_URL: websiteUrl, PRINT_EMAILS } = env;
  if (PRINT_EMAILS === "yes" && websiteUrl) return { send: printEmail, websiteUrl: checkedUrl(websiteUrl) };
  if (!apiKey && !from) return undefined;
  if (!apiKey || !from || !websiteUrl) throw new Error("Emails need RESEND_API_KEY, EMAIL_FROM and WEBSITE_URL together");
  return { send: resendSender({ apiKey, from }), websiteUrl: checkedUrl(websiteUrl) };
}

function checkedUrl(value: string): string {
  const { origin, protocol, hostname } = new URL(value);
  if (protocol !== "https:" && hostname !== "localhost") throw new Error("WEBSITE_URL must start with https://");
  return origin;
}

/** Resend keeps a key for 24 hours. In that time a second try with the same key sends nothing. */
export function resendSender({ apiKey, from }: { apiKey: string; from: string }, request: typeof fetch = fetch): SendEmail {
  return async ({ to, subject, text, key }) => {
    const response = await request(RESEND, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return;
    const { name } = await response.json().catch(() => ({})) as { name?: string };
    // The service has this key with another text: the first try arrived, and the parent changed a name after it.
    if (response.status === 409 && name === "invalid_idempotent_request") return;
    // The message of the service can contain the address, so only the status and the name go to the log.
    throw new Error(`The email service answered ${response.status} ${name ?? ""}`.trim());
  };
}

/** For work on your own computer. */
async function printEmail({ to, subject, text }: Email): Promise<void> {
  console.log(`--- email to ${to}: ${subject}\n${text}\n---`);
}
