import { randomUUID } from "node:crypto";
import pg from "pg";

const URL = process.env.TEST_DATABASE_URL ?? "postgres://cradlepath:cradlepath@127.0.0.1:5445/cradlepath_test";

export interface TestDatabase {
  pool: pg.Pool;
  close: () => Promise<void>;
}

/** Each test file gets its own schema and removes only that one, so a wrong address cannot damage other tables. */
export async function openTestDatabase(): Promise<TestDatabase> {
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: URL, max: 1 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString: URL, max: 4, options: `-c search_path=${schema}` });
  return {
    pool,
    close: async () => {
      await pool.end();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    },
  };
}
