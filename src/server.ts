import pg from "pg";
import { loadClinics } from "./clinics/load.ts";
import { migrate } from "./database/migrate.ts";
import { loadNigeriaSchedule } from "./schedule/load.ts";
import { createApp } from "./web/app.ts";

const { DATABASE_URL, HOST = "127.0.0.1", PORT = "3000" } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is not set");

const pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5_000, statement_timeout: 10_000 });
const app = await createApp({ pool, schedule: loadNigeriaSchedule(), clinics: loadClinics(), now: () => new Date() });
// Without this, a database that restarts stops the server, because a waiting connection reports its error here.
pool.on("error", (error) => app.log.error({ errorName: error.name, stack: error.stack }, "database connection lost"));

app.log.info({ added: await migrate(pool) }, "database is ready");
await app.listen({ host: HOST, port: Number(PORT) });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.close().then(() => pool.end()).catch((error: Error) => {
      app.log.error({ stack: error.stack }, "the server did not stop correctly");
      process.exitCode = 1;
    });
  });
}
