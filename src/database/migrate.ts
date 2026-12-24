import { readdir, readFile } from "node:fs/promises";
import type { Pool } from "pg";
import { inTransaction } from "./transaction.ts";

const FOLDER = new URL("../../migrations/", import.meta.url);
/** Any constant number. Two servers that start together then migrate one after the other. */
const LOCK_KEY = 601_001;

/** Runs each new file in the folder one time, in name order. All of them succeed, or none does. */
export async function migrate(pool: Pool): Promise<string[]> {
  const files = (await readdir(FOLDER)).filter((name) => name.endsWith(".sql")).sort();
  return inTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    await client.query("CREATE TABLE IF NOT EXISTS migration (name text PRIMARY KEY, ran_at timestamptz NOT NULL DEFAULT now())");
    const { rows } = await client.query<{ name: string }>("SELECT name FROM migration");
    const done = new Set(rows.map((row) => row.name));
    const added = files.filter((name) => !done.has(name));
    for (const name of added) {
      await client.query(await readFile(new URL(name, FOLDER), "utf8"));
      await client.query("INSERT INTO migration (name) VALUES ($1)", [name]);
    }
    return added;
  });
}
