import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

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

type AuditLog = {
  at: string;
  action: string;
  actorType: "public" | "admin" | "system";
  actorId?: string | null;
  metadata?: Record<string, unknown>;
};

type StoreShape = {
  currentBatch: CurrentBatchInfo | null;
  deposits: StoredDeposit[];
  claims: StoredClaim[];
  auditLogs: AuditLog[];
  liveSource: LiveSourceInfo | null;
};

const STORE_PATH = path.join(process.cwd(), "assets", "data", "store.json");

const EMPTY_STORE: StoreShape = {
  currentBatch: null,
  deposits: [],
  claims: [],
  auditLogs: [],
  liveSource: null
};

async function ensureStore(): Promise<void> {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  try {
    await readFile(STORE_PATH, "utf8");
  } catch {
    await writeFile(STORE_PATH, JSON.stringify(EMPTY_STORE, null, 2), "utf8");
  }
}

async function readStore(): Promise<StoreShape> {
  await ensureStore();
  const raw = await readFile(STORE_PATH, "utf8");
  try {
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    return {
      currentBatch: parsed.currentBatch ?? null,
      deposits: parsed.deposits ?? [],
      claims: parsed.claims ?? [],
      auditLogs: parsed.auditLogs ?? [],
      liveSource: parsed.liveSource ?? null
    };
  } catch {
    return { ...EMPTY_STORE };
  }
}

async function writeStore(store: StoreShape): Promise<void> {
  await ensureStore();
  await writeFile(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
}

export async function getCurrentUploadInfo(): Promise<CurrentBatchInfo | null> {
  const store = await readStore();
  return store.currentBatch;
}

export async function getLiveSourceInfo(): Promise<LiveSourceInfo | null> {
  const store = await readStore();
  return store.liveSource;
}

export async function setLiveSource(url: string) {
  const store = await readStore();
  store.liveSource = {
    url,
    configuredAt: new Date().toISOString(),
    lastSyncedAt: null,
    lastSyncError: null,
    lastFileName: null
  };
  store.auditLogs.push({
    at: new Date().toISOString(),
    action: "set_live_source",
    actorType: "admin",
    metadata: { url }
  });
  await writeStore(store);
}

export async function clearLiveSource() {
  const store = await readStore();
  if (!store.liveSource) return;

  store.auditLogs.push({
    at: new Date().toISOString(),
    action: "clear_live_source",
    actorType: "admin",
    metadata: { previousUrl: store.liveSource.url }
  });
  store.liveSource = null;
  await writeStore(store);
}

export async function clearCurrentUpload(): Promise<CurrentBatchInfo | null> {
  const store = await readStore();
  const previous = store.currentBatch;

  store.currentBatch = null;
  store.deposits = [];
  store.auditLogs.push({
    at: new Date().toISOString(),
    action: "clear_current_upload",
    actorType: "admin",
    metadata: previous
      ? {
          batchId: previous.id,
          filename: previous.filename,
          savedPath: previous.savedPath,
          rowCount: previous.rowCount
        }
      : { note: "no_current_batch" }
  });

  await writeStore(store);
  return previous;
}

export async function updateLiveSourceStatus(input: {
  lastSyncedAt?: string | null;
  lastSyncError?: string | null;
  lastFileName?: string | null;
}) {
  const store = await readStore();
  if (!store.liveSource) return;

  if (input.lastSyncedAt !== undefined) store.liveSource.lastSyncedAt = input.lastSyncedAt;
  if (input.lastSyncError !== undefined) store.liveSource.lastSyncError = input.lastSyncError;
  if (input.lastFileName !== undefined) store.liveSource.lastFileName = input.lastFileName;

  await writeStore(store);
}

export async function getCurrentFields(defaultFields: { label: string; field: string }[]) {
  const store = await readStore();
  if (!store.currentBatch) return defaultFields;

  const fields = store.currentBatch.headings
    .map((label) => ({ label, field: store.currentBatch?.normalizedMap[label] ?? "" }))
    .filter((item) => item.field);

  return fields.length > 0 ? fields : defaultFields;
}

export async function replaceCurrentUpload(input: { batch: CurrentBatchInfo; deposits: StoredDeposit[] }) {
  const store = await readStore();
  store.currentBatch = input.batch;
  store.deposits = input.deposits;
  store.auditLogs.push({
    at: new Date().toISOString(),
    action: "replace_current_upload",
    actorType: "system",
    metadata: {
      batchId: input.batch.id,
      filename: input.batch.filename,
      savedPath: input.batch.savedPath,
      rowCount: input.batch.rowCount
    }
  });
  await writeStore(store);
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
    if (qIso && cIso) {
      return qIso === cIso;
    }
  }

  return cell.toLowerCase().includes(query.toLowerCase());
}

export async function searchDeposits(filters: { field: string; value: string }[]): Promise<StoredDeposit[]> {
  const store = await readStore();

  return store.deposits
    .filter((deposit) =>
      filters.every((filterItem) =>
        matchesFilter(deposit.normalizedData[filterItem.field] ?? "", filterItem.field, filterItem.value)
      )
    )
    .slice(0, 20);
}

export async function getClaimFlagsForDepositIds(depositIds: number[]) {
  const store = await readStore();
  const flags: Record<number, { claimed: boolean; issued: boolean }> = {};

  for (const id of depositIds) {
    const related = store.claims.filter((claim) => claim.depositId === id);
    flags[id] = {
      claimed: related.length > 0,
      issued: related.some((claim) => claim.status === "approved")
    };
  }

  return flags;
}

export async function createClaim(input: {
  depositId: number;
  nameInReceipt: string;
  address: string;
  email: string;
  mobile: string;
}): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" | "DUPLICATE" }> {
  const store = await readStore();
  const deposit = store.deposits.find((item) => item.id === input.depositId);
  if (!deposit) return { ok: false, code: "NOT_FOUND" };

  if (store.claims.some((claim) => claim.depositId === input.depositId && claim.status === "pending")) {
    return { ok: false, code: "DUPLICATE" };
  }

  const nextId = (store.claims.at(-1)?.id ?? 0) + 1;
  store.claims.push({
    id: nextId,
    depositId: input.depositId,
    nameInReceipt: input.nameInReceipt,
    address: input.address,
    email: input.email,
    mobile: input.mobile,
    status: "pending",
    adminRemark: null,
    createdAt: new Date().toISOString(),
    reviewedAt: null,
    sourceReceiptNo: deposit.receiptNo,
    sourceUtrNo: deposit.utrNo,
    sourceAmount: deposit.amount !== null && deposit.amount !== undefined ? String(deposit.amount) : null,
    sourceDateOfDeposit: deposit.dateOfDeposit
  });

  await writeStore(store);
  return { ok: true };
}

export async function listClaims(status: string | null, q: string | null) {
  const store = await readStore();
  const search = (q ?? "").trim().toLowerCase();

  const rows = store.claims
    .filter((claim) => (!status ? true : claim.status === status))
    .map((claim) => {
      const dep = store.deposits.find((item) => item.id === claim.depositId);
      return {
        id: claim.id,
        deposit_id: claim.depositId,
        name_in_receipt: claim.nameInReceipt,
        address: claim.address,
        email: claim.email,
        mobile: claim.mobile,
        status: claim.status,
        admin_remark: claim.adminRemark,
        created_at: claim.createdAt,
        reviewed_at: claim.reviewedAt,
        receipt_no: dep?.receiptNo ?? claim.sourceReceiptNo ?? null,
        utr_no: dep?.utrNo ?? claim.sourceUtrNo ?? null,
        amount: (dep?.amount !== null && dep?.amount !== undefined ? String(dep.amount) : null) ?? claim.sourceAmount,
        date_of_deposit: dep?.dateOfDeposit ?? claim.sourceDateOfDeposit ?? null
      };
    })
    .filter((row) => {
      if (!search) return true;
      return [row.name_in_receipt, row.email, row.receipt_no, row.utr_no]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search));
    })
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  return rows;
}

export async function reviewClaim(
  claimId: number,
  nextStatus: "approved" | "rejected",
  remark: string | null
): Promise<boolean> {
  const store = await readStore();
  const claim = store.claims.find((item) => item.id === claimId);
  if (!claim || claim.status !== "pending") return false;

  claim.status = nextStatus;
  claim.adminRemark = remark;
  claim.reviewedAt = new Date().toISOString();

  await writeStore(store);
  return true;
}
