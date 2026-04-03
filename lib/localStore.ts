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

type FileStore = {
  currentBatch: CurrentBatchInfo | null;
  deposits: StoredDeposit[];
};

export type ClaimSourceRow = {
  id: number;
  receipt_no: string | null;
  utr_no: string | null;
  amount: string | null;
  date_of_deposit: string | null;
};

const STORE_DIR =
  process.env.LOCAL_STORE_DIR?.trim() ||
  (process.env.VERCEL ? path.join("/tmp", "crewi-storage") : path.join(process.cwd(), "assets", "storage"));
const STORE_FILE = path.join(STORE_DIR, "current-upload.json");

async function ensureStoreDir(): Promise<void> {
  await mkdir(STORE_DIR, { recursive: true });
}

function emptyStore(): FileStore {
  return { currentBatch: null, deposits: [] };
}

async function readStore(): Promise<FileStore> {
  try {
    const raw = await readFile(STORE_FILE, "utf8");
    const parsed = JSON.parse(raw) as FileStore;
    return {
      currentBatch: parsed.currentBatch ?? null,
      deposits: Array.isArray(parsed.deposits) ? parsed.deposits : []
    };
  } catch {
    return emptyStore();
  }
}

async function writeStore(store: FileStore): Promise<void> {
  await ensureStoreDir();
  await writeFile(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
}

export async function getCurrentUploadInfo(): Promise<CurrentBatchInfo | null> {
  const store = await readStore();
  return store.currentBatch;
}

export async function getCurrentFields(defaultFields: { label: string; field: string }[]) {
  const currentBatch = (await readStore()).currentBatch;
  if (!currentBatch) return defaultFields;

  const fields = currentBatch.headings
    .map((label) => ({ label, field: currentBatch.normalizedMap[label] ?? "" }))
    .filter((item) => item.field);

  return fields.length > 0 ? fields : defaultFields;
}

export async function replaceCurrentUpload(input: { batch: CurrentBatchInfo; deposits: StoredDeposit[] }) {
  await writeStore({
    currentBatch: input.batch,
    deposits: input.deposits
  });
}

export async function clearCurrentUpload(): Promise<CurrentBatchInfo | null> {
  const store = await readStore();
  const previous = store.currentBatch;
  await writeStore(emptyStore());
  return previous;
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

function candidateFields(field: string): string[] {
  const f = field.trim().toLowerCase();

  if (f === "date_of_deposit") {
    return [
      "date_of_deposit",
      "date_of_deposit_cash_received",
      "date_of_cash_received",
      "cash_received_date",
      "deposit_date"
    ];
  }

  if (f === "date_of_receipt" || f === "receipt_date" || f === "recipt_date") {
    return ["date_of_receipt", "receipt_date", "recipt_date"];
  }

  if (f === "name_as_per_banks_statement") {
    return ["name_as_per_banks_statement", "name", "name_in_receipt", "name_in_recipt", "depositor_name"];
  }

  return [field];
}

export async function searchDeposits(filters: { field: string; value: string }[]): Promise<StoredDeposit[]> {
  const store = await readStore();
  const rows = store.deposits;

  const filtered = rows.filter((row) => {
    const normalized = row.normalizedData ?? {};

    return filters.every((filterItem) => {
      const fieldsToTry = candidateFields(filterItem.field);
      return fieldsToTry.some((field) =>
        matchesFilter(String(normalized[field] ?? ""), filterItem.field, filterItem.value)
      );
    });
  });

  return filtered.slice(0, 20);
}

export async function getDepositSourceForClaim(depositId: number): Promise<ClaimSourceRow | null> {
  const store = await readStore();
  const row = store.deposits.find((deposit) => deposit.id === depositId);
  if (!row) return null;

  return {
    id: row.id,
    receipt_no: row.receiptNo,
    utr_no: row.utrNo,
    amount: row.amount !== null && row.amount !== undefined ? String(row.amount) : null,
    date_of_deposit: row.dateOfDeposit
  };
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
