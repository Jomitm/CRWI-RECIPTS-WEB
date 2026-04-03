import { Pool } from "pg";

let pool: Pool | null = null;

function getPool(): Pool {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  pool = new Pool({ connectionString });
  return pool;
}

export async function sql<T = unknown>(queryText: string, values: unknown[] = []): Promise<T[]> {
  const result = await getPool().query(queryText, values);
  return result.rows as T[];
}
