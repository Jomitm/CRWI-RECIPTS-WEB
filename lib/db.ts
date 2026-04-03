import { Pool, PoolClient, QueryResultRow } from "pg";

let pool: Pool | null = null;
let initPromise: Promise<void> | null = null;

function getPool(): Pool {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false } });
  return pool;
}

async function ensureSchema(): Promise<void> {
  if (initPromise) {
    await initPromise;
    return;
  }

  initPromise = (async () => {
    const p = getPool();

    const statements = [
      `CREATE TABLE IF NOT EXISTS admins (
        id BIGSERIAL PRIMARY KEY,
        name TEXT,
        email TEXT UNIQUE,
        api_token TEXT UNIQUE,
        role TEXT NOT NULL DEFAULT 'admin',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS import_batches (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        saved_path TEXT NOT NULL DEFAULT '',
        headings JSONB NOT NULL,
        normalized_map JSONB NOT NULL,
        row_count INTEGER NOT NULL,
        is_current BOOLEAN NOT NULL DEFAULT FALSE,
        uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS saved_path TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS is_current BOOLEAN NOT NULL DEFAULT FALSE`,
      `CREATE TABLE IF NOT EXISTS deposits (
        id BIGSERIAL PRIMARY KEY,
        batch_id TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
        raw_data JSONB NOT NULL,
        normalized_data JSONB NOT NULL,
        searchable_text TEXT NOT NULL,
        record_hash TEXT NOT NULL,
        is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
        receipt_no TEXT,
        utr_no TEXT,
        amount NUMERIC(12, 2),
        date_of_deposit DATE,
        date_of_receipt DATE,
        depositor_name TEXT,
        purpose TEXT,
        mail_id TEXT,
        mobile TEXT,
        address TEXT,
        pan TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE deposits ADD COLUMN IF NOT EXISTS date_of_receipt DATE`,
      `CREATE INDEX IF NOT EXISTS idx_deposits_batch_id ON deposits(batch_id)`,
      `CREATE INDEX IF NOT EXISTS idx_deposits_receipt_no ON deposits(receipt_no)`,
      `CREATE INDEX IF NOT EXISTS idx_deposits_utr_no ON deposits(utr_no)`,
      `CREATE INDEX IF NOT EXISTS idx_deposits_hash ON deposits(record_hash)`,
      `CREATE INDEX IF NOT EXISTS idx_deposits_normalized_data ON deposits USING GIN(normalized_data)`,
      `CREATE TABLE IF NOT EXISTS claims (
        id BIGSERIAL PRIMARY KEY,
        deposit_id BIGINT NOT NULL REFERENCES deposits(id) ON DELETE CASCADE,
        name_in_receipt TEXT NOT NULL,
        address TEXT NOT NULL,
        email TEXT NOT NULL,
        mobile TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
        admin_remark TEXT,
        reviewed_by_admin_id BIGINT REFERENCES admins(id),
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_deposit_id_key`,
      `CREATE INDEX IF NOT EXISTS idx_claims_deposit_id ON claims(deposit_id)`,
      `CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(status)`,
      `CREATE INDEX IF NOT EXISTS idx_claims_created_at ON claims(created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGSERIAL PRIMARY KEY,
        actor_type TEXT NOT NULL,
        actor_id TEXT,
        action TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action)`,
      `CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC)`
    ];

    for (const statement of statements) {
      await p.query(statement);
    }
  })();

  try {
    await initPromise;
  } catch (error) {
    initPromise = null;
    throw error;
  }
}

export async function sql<T extends QueryResultRow = QueryResultRow>(
  queryText: string,
  values: unknown[] = []
): Promise<T[]> {
  await ensureSchema();
  const result = await getPool().query<T>(queryText, values);
  return result.rows;
}

export async function withTransaction<T>(
  runner: (client: PoolClient) => Promise<T>
): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();

  try {
    await client.query("BEGIN");
    const value = await runner(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
