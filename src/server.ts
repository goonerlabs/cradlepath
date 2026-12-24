import pg from "pg";
import { loadClinics } from "./clinics/load.ts";
import { migrate } from "./database/migrate.ts";
import { readEmailSettings } from "./email/sender.ts";
import { sendReminders } from "./reminder/reminders.ts";
import { loadNigeriaSchedule } from "./schedule/load.ts";
import { createApp } from "./web/app.ts";

const { DATABASE_URL, HOST = "127.0.0.1", PORT = "3000" } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is not set");

const pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5_000, statement_timeout: 10_000 });
const schedule = loadNigeriaSchedule();
const email = readEmailSettings(process.env);
const app = await createApp({ pool, schedule, clinics: loadClinics(), now: () => new Date(), email });
// Without this, a database that restarts stops the server, because a waiting connection reports its error here.
pool.on("error", (error) => app.log.error({ errorName: error.name, stack: error.stack }, "database connection lost"));

app.log.info({ added: await migrate(pool) }, "database is ready");
await app.listen({ host: HOST, port: Number(PORT) });

const REMINDER_PAUSE_MS = 10 * 60_000;
let nextRun: NodeJS.Timeout | undefined;
let currentRun: Promise<void> | undefined;

/** The next run starts only after this one ends, so that two runs never overlap. */
async function runReminders(settings: NonNullable<typeof email>): Promise<void> {
  const onError = (error: Error): void => app.log.error({ stack: error.stack }, "a reminder was not sent");
  try {
    const sent = await sendReminders({ pool, schedule, email: settings, now: new Date(), onError });
    if (sent > 0) app.log.info({ sent }, "reminders sent");
  } catch (error) {
    onError(error as Error);
  }
  if (!stopping) nextRun = setTimeout(() => { currentRun = runReminders(settings); }, REMINDER_PAUSE_MS);
}
let stopping = false;
if (email) currentRun = runReminders(email);
else app.log.warn("no email service is set, so no reminder goes out");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopping = true;
    clearTimeout(nextRun);
    app.close().then(() => currentRun).then(() => pool.end()).catch((error: Error) => {
      app.log.error({ stack: error.stack }, "the server did not stop correctly");
      process.exitCode = 1;
    });
  });
}
