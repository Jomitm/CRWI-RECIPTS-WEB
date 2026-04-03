import { PoolClient } from "pg";
import { sql, withTransaction } from "@/lib/db";

export type StoredDeposit = {
  id: number;
  rawData: Record<string, string>;
  normalizedData: Record<string, string>;
  recordHash: string;
  isDuplicate: boolean;
  receiptNo: string | null;
  utrNo: string | null;
  amount: number | null;
  dateOfDeposit: string | null;
  dateOfReceipt: string | null;
  depositorName: string | null;
  purpose: string | null;
  mailId: string | null;
  mobile: string | null;
  address: string | null;
  pan: string | null;
};

export type StoredClaim = {
  id: number;
  depositId: number;
  nameInReceipt: string;
  address: string;
  email: string;
  mobile: string;
  status: "pending" | "approved" | "rejected";
  adminRemark: string | null;
  createdAt: string;
  reviewedAt: string | null;
  sourceReceiptNo: string | null;
  sourceUtrNo: string | null;
  sourceAmount: string | null;
  sourceDateOfDeposit: string | null;
};

export type CurrentBatchInfo = {
  id: string;
  filename: string;
  savedPath: string;
  headings: string[];
  normalizedMap: Record<string, string>;
  rowCount: number;
  uploadedAt: string;
};

export type LiveSourceInfo = {
  url: string;
  configuredAt: string;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  lastFileName: string | null;
};

type BatchRow = {
  id: string;
  filename: string;
  saved_path: string;
  headings: string[];
  normalized_map: Record<string, string>;
  row_count: number;
  uploaded_at: string;
};

type DepositRow = {
  id: number;
  raw_data: Record<string, string>;
  normalized_data: Record<string, string>;
  record_hash: string;
  is_duplicate: boolean;
  receipt_no: string | null;
  utr_no: string | null;
  amount: string | number | null;
  date_of_deposit: string | null;
  date_of_receipt: string | null;
  depositor_name: string | null;
  purpose: string | null;
  mail_id: string | null;
  mobile: string | null;
  address: string | null;
  pan: string | null;
};

function parseNullableNumber(value: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapDepositRow(row: DepositRow): StoredDeposit {
  return {
    id: Number(row.id),
    rawData: row.raw_data ?? {},
    normalizedData: row.normalized_data ?? {},
    recordHash: row.record_hash,
    isDuplicate: Boolean(row.is_duplicate),
    receiptNo: row.receipt_no,
    utrNo: row.utr_no,
    amount: parseNullableNumber(row.amount),
    dateOfDeposit: row.date_of_deposit,
    dateOfReceipt: row.date_of_receipt,
    depositorName: row.depositor_name,
    purpose: row.purpose,
    mailId: row.mail_id,
    mobile: row.mobile,
    address: row.address,
    pan: row.pan
  };
}

function toCurrentBatchInfo(row: BatchRow): CurrentBatchInfo {
  return {
    id: row.id,
    filename: row.filename,
    savedPath: row.saved_path,
    headings: Array.isArray(row.headings) ? row.headings : [],
    normalizedMap: row.normalized_map ?? {},
    rowCount: Number(row.row_count ?? 0),
    uploadedAt: row.uploaded_at
  };
}

async function getCurrentBatch(): Promise<CurrentBatchInfo | null> {
  const rows = await sql<BatchRow>(
    `SELECT id, filename, saved_path, headings, normalized_map, row_count, uploaded_at
       FROM import_batches
      WHERE is_current = TRUE
      ORDER BY uploaded_at DESC
      LIMIT 1`
  );

  if (rows.length === 0) return null;
  return toCurrentBatchInfo(rows[0]);
}

export async function getCurrentUploadInfo(): Promise<CurrentBatchInfo | null> {
  return getCurrentBatch();
}

export async function getCurrentFields(defaultFields: { label: string; field: string }[]) {
  const currentBatch = await getCurrentBatch();
  if (!currentBatch) return defaultFields;

  const fields = currentBatch.headings
    .map((label) => ({ label, field: currentBatch.normalizedMap[label] ?? "" }))
    .filter((item) => item.field);

  return fields.length > 0 ? fields : defaultFields;
}

function buildSearchableText(rawData: Record<string, string>, normalizedData: Record<string, string>): string {
  return `${Object.values(rawData).join(" ")} ${Object.values(normalizedData).join(" ")}`.toLowerCase();
}

async function insertDeposit(client: PoolClient, batchId: string, deposit: StoredDeposit) {
  await client.query(
    `INSERT INTO deposits (
      batch_id,
      raw_data,
      normalized_data,
      searchable_text,
      record_hash,
      is_duplicate,
      receipt_no,
      utr_no,
      amount,
      date_of_deposit,
      date_of_receipt,
      depositor_name,
      purpose,
      mail_id,
      mobile,
      address,
      pan
    ) VALUES (
      $1,$2::jsonb,$3::jsonb,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17
    )`,
    [
      batchId,
      JSON.stringify(deposit.rawData ?? {}),
      JSON.stringify(deposit.normalizedData ?? {}),
      buildSearchableText(deposit.rawData ?? {}, deposit.normalizedData ?? {}),
      deposit.recordHash,
      deposit.isDuplicate,
      deposit.receiptNo,
      deposit.utrNo,
      deposit.amount,
      deposit.dateOfDeposit,
      deposit.dateOfReceipt,
      deposit.depositorName,
      deposit.purpose,
      deposit.mailId,
      deposit.mobile,
      deposit.address,
      deposit.pan
    ]
  );
}

export async function replaceCurrentUpload(input: { batch: CurrentBatchInfo; deposits: StoredDeposit[] }) {
  await withTransaction(async (client) => {
    await client.query(`UPDATE import_batches SET is_current = FALSE WHERE is_current = TRUE`);

    await client.query(
      `INSERT INTO import_batches (
        id, filename, saved_path, headings, normalized_map, row_count, is_current, uploaded_at
      ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,TRUE,$7)`,
      [
        input.batch.id,
        input.batch.filename,
        input.batch.savedPath ?? "",
        JSON.stringify(input.batch.headings ?? []),
        JSON.stringify(input.batch.normalizedMap ?? {}),
        input.batch.rowCount,
        input.batch.uploadedAt
      ]
    );

    for (const deposit of input.deposits) {
      await insertDeposit(client, input.batch.id, deposit);
    }

    await client.query(
      `INSERT INTO audit_logs (actor_type, action, metadata)
       VALUES ('system', 'replace_current_upload', $1::jsonb)`,
      [
        JSON.stringify({
          batchId: input.batch.id,
          filename: input.batch.filename,
          savedPath: input.batch.savedPath,
          rowCount: input.batch.rowCount
        })
      ]
    );
  });
}

export async function clearCurrentUpload(): Promise<CurrentBatchInfo | null> {
  return withTransaction(async (client) => {
    const currentRows = await client.query<BatchRow>(
      `SELECT id, filename, saved_path, headings, normalized_map, row_count, uploaded_at
         FROM import_batches
        WHERE is_current = TRUE
        ORDER BY uploaded_at DESC
        LIMIT 1`
    );

    const previous = currentRows.rows[0] ? toCurrentBatchInfo(currentRows.rows[0]) : null;

    await client.query(`UPDATE import_batches SET is_current = FALSE WHERE is_current = TRUE`);

    await client.query(
      `INSERT INTO audit_logs (actor_type, action, metadata)
       VALUES ('admin', 'clear_current_upload', $1::jsonb)`,
      [JSON.stringify(previous ?? { note: "no_current_batch" })]
    );

    return previous;
  });
}

function normalizeDateToken(value: string): string | null {
  const clean = value.trim();
  if (!clean) return null;

  const dmy = clean.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, "0");
    const month = dmy[2].padStart(2, "0");
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }

  const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return clean;

  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function isDateLikeField(field: string): boolean {
  return field.toLowerCase().includes("date");
}

function matchesFilter(cellValue: string, field: string, queryValue: string): boolean {
  const cell = cellValue.trim();
  const query = queryValue.trim();
  if (!cell || !query) return false;

  if (isDateLikeField(field)) {
    const qIso = normalizeDateToken(query);
    const cIso = normalizeDateToken(cell);
    if (qIso && cIso) return qIso === cIso;
  }

  return cell.toLowerCase().includes(query.toLowerCase());
}

export async function searchDeposits(filters: { field: string; value: string }[]): Promise<StoredDeposit[]> {
  const currentBatch = await getCurrentBatch();
  if (!currentBatch) return [];

  const rows = await sql<DepositRow>(
    `SELECT id, raw_data, normalized_data, record_hash, is_duplicate, receipt_no, utr_no,
            amount, date_of_deposit, date_of_receipt, depositor_name, purpose, mail_id, mobile, address, pan
       FROM deposits
      WHERE batch_id = $1
      ORDER BY id ASC`,
    [currentBatch.id]
  );

  const filtered = rows.filter((row) => {
    const normalized = row.normalized_data ?? {};
    return filters.every((filterItem) =>
      matchesFilter(String(normalized[filterItem.field] ?? ""), filterItem.field, filterItem.value)
    );
  });

  return filtered.slice(0, 20).map(mapDepositRow);
}

type ClaimFlagRow = {
  deposit_id: number;
  claimed: boolean;
  issued: boolean;
};

export async function getClaimFlagsForDepositIds(depositIds: number[]) {
  const flags: Record<number, { claimed: boolean; issued: boolean }> = {};
  if (depositIds.length === 0) return flags;

  const rows = await sql<ClaimFlagRow>(
    `SELECT deposit_id,
            (COUNT(*) > 0) AS claimed,
            BOOL_OR(status = 'approved') AS issued
       FROM claims
      WHERE deposit_id = ANY($1::bigint[])
      GROUP BY deposit_id`,
    [depositIds]
  );

  for (const id of depositIds) {
    flags[id] = { claimed: false, issued: false };
  }

  for (const row of rows) {
    flags[Number(row.deposit_id)] = {
      claimed: Boolean(row.claimed),
      issued: Boolean(row.issued)
    };
  }

  return flags;
}

type DepositExistsRow = { id: number };
type PendingClaimRow = { id: number };

export async function createClaim(input: {
  depositId: number;
  nameInReceipt: string;
  address: string;
  email: string;
  mobile: string;
}): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" | "DUPLICATE" }> {
  return withTransaction(async (client) => {
    const depositRows = await client.query<DepositExistsRow>(
      `SELECT id FROM deposits WHERE id = $1 LIMIT 1`,
      [input.depositId]
    );

    if (depositRows.rows.length === 0) {
      return { ok: false, code: "NOT_FOUND" };
    }

    const pendingRows = await client.query<PendingClaimRow>(
      `SELECT id FROM claims WHERE deposit_id = $1 AND status = 'pending' LIMIT 1`,
      [input.depositId]
    );

    if (pendingRows.rows.length > 0) {
      return { ok: false, code: "DUPLICATE" };
    }

    await client.query(
      `INSERT INTO claims (
        deposit_id, name_in_receipt, address, email, mobile, status, admin_remark, reviewed_at
      ) VALUES ($1,$2,$3,$4,$5,'pending',NULL,NULL)`,
      [input.depositId, input.nameInReceipt, input.address, input.email, input.mobile]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_type, action, metadata)
       VALUES ('public', 'create_claim', $1::jsonb)`,
      [JSON.stringify({ depositId: input.depositId })]
    );

    return { ok: true };
  });
}

type ListClaimRow = {
  id: number;
  deposit_id: number;
  name_in_receipt: string;
  address: string;
  email: string;
  mobile: string;
  status: "pending" | "approved" | "rejected";
  admin_remark: string | null;
  created_at: string;
  reviewed_at: string | null;
  receipt_no: string | null;
  utr_no: string | null;
  amount: string | null;
  date_of_deposit: string | null;
};

export async function listClaims(status: string | null, q: string | null) {
  const params: unknown[] = [];
  const whereParts: string[] = [];

  if (status) {
    params.push(status);
    whereParts.push(`c.status = $${params.length}`);
  }

  const search = (q ?? "").trim();
  if (search) {
    params.push(`%${search.toLowerCase()}%`);
    whereParts.push(
      `(LOWER(c.name_in_receipt) LIKE $${params.length}
      OR LOWER(c.email) LIKE $${params.length}
      OR LOWER(COALESCE(d.receipt_no, '')) LIKE $${params.length}
      OR LOWER(COALESCE(d.utr_no, '')) LIKE $${params.length})`
    );
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";

  const rows = await sql<ListClaimRow>(
    `SELECT c.id,
            c.deposit_id,
            c.name_in_receipt,
            c.address,
            c.email,
            c.mobile,
            c.status,
            c.admin_remark,
            c.created_at,
            c.reviewed_at,
            d.receipt_no,
            d.utr_no,
            CASE WHEN d.amount IS NULL THEN NULL ELSE d.amount::text END AS amount,
            d.date_of_deposit::text AS date_of_deposit
       FROM claims c
       LEFT JOIN deposits d ON d.id = c.deposit_id
       ${whereSql}
      ORDER BY c.created_at DESC`,
    params
  );

  return rows;
}

type ClaimStatusRow = { status: "pending" | "approved" | "rejected" };

export async function reviewClaim(
  claimId: number,
  nextStatus: "approved" | "rejected",
  remark: string | null
): Promise<boolean> {
  return withTransaction(async (client) => {
    const claimRows = await client.query<ClaimStatusRow>(
      `SELECT status FROM claims WHERE id = $1 LIMIT 1`,
      [claimId]
    );

    if (claimRows.rows.length === 0 || claimRows.rows[0].status !== "pending") {
      return false;
    }

    await client.query(
      `UPDATE claims
          SET status = $1,
              admin_remark = $2,
              reviewed_at = NOW(),
              updated_at = NOW()
        WHERE id = $3`,
      [nextStatus, remark, claimId]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_type, action, metadata)
       VALUES ('admin', 'review_claim', $1::jsonb)`,
      [JSON.stringify({ claimId, status: nextStatus })]
    );

    return true;
  });
}

// Live-link feature removed from UI. Keep compatibility stubs for existing imports/routes.
export async function getLiveSourceInfo(): Promise<LiveSourceInfo | null> {
  return null;
}

export async function setLiveSource(_url: string): Promise<void> {
  return;
}

export async function clearLiveSource(): Promise<void> {
  return;
}

export async function updateLiveSourceStatus(_input: {
  lastSyncedAt?: string | null;
  lastSyncError?: string | null;
  lastFileName?: string | null;
}): Promise<void> {
  return;
}
