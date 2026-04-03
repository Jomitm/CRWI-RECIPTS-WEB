import { createHash, randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import * as XLSX from "xlsx";
import { normalizeCell, normalizeHeading } from "@/lib/format";
import { replaceCurrentUpload, type StoredDeposit } from "@/lib/localStore";

const ALLOWED_EXTENSIONS = new Set([".xlsx", ".xls", ".xlsm", ".csv"]);

function pickFirst(values: Record<string, string>, keys: string[]): string | null {
  for (const key of keys) {
    const value = values[key];
    if (value && value.trim().length > 0) return value.trim();
  }
  return null;
}

function pickByToken(values: Record<string, string>, includeTokens: string[], excludeTokens: string[] = []): string | null {
  for (const key of Object.keys(values)) {
    const normalized = key.toLowerCase();
    const matchesInclude = includeTokens.every((token) => normalized.includes(token));
    const matchesExclude = excludeTokens.some((token) => normalized.includes(token));
    if (!matchesInclude || matchesExclude) continue;

    const value = values[key];
    if (value && value.trim().length > 0) return value.trim();
  }
  return null;
}

function parseAmount(value: string | null): number | null {
  if (!value) return null;
  const cleaned = value.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDate(value: string | null): string | null {
  if (!value) return null;
  const clean = value.trim();

  const dotSlash = clean.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dotSlash) {
    const day = dotSlash[1].padStart(2, "0");
    const month = dotSlash[2].padStart(2, "0");
    const year = dotSlash[3];
    return `${year}-${month}-${day}`;
  }

  const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return clean;

  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export function isSupportedImportFile(name: string): boolean {
  const ext = path.extname(name).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext);
}

type ParsedDepositData = {
  headings: string[];
  normalizedMap: Record<string, string>;
  deposits: StoredDeposit[];
  rowCount: number;
};

function parseWorkbook(buffer: Buffer): ParsedDepositData {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) throw new Error("No worksheet found");

  const sheet = workbook.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: false
  });

  if (rows.length === 0) throw new Error("No data rows found");

  const headings = Object.keys(rows[0]).map((value) => String(value).trim());
  const normalizedMap: Record<string, string> = {};
  headings.forEach((heading) => {
    normalizedMap[heading] = normalizeHeading(heading);
  });

  const deposits: StoredDeposit[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const rawData: Record<string, string> = {};
    const normalizedData: Record<string, string> = {};

    for (const heading of headings) {
      const value = normalizeCell(row[heading]);
      rawData[heading] = value;
      normalizedData[normalizedMap[heading]] = value;
    }

    const recordHash = createHash("sha256").update(JSON.stringify(normalizedData)).digest("hex");

    const dateOfDepositRaw =
      pickFirst(normalizedData, [
        "date_of_deposit",
        "date_of_deposit_cash_received",
        "date_of_cash_received",
        "cash_received_date",
        "deposit_date"
      ]) ??
      pickByToken(normalizedData, ["date", "deposit"], ["cheque", "chq"]) ??
      pickByToken(normalizedData, ["cash", "received", "date"]);

    const dateOfReceiptRaw =
      pickFirst(normalizedData, ["receipt_date", "recipt_date", "date_of_receipt"]) ??
      pickByToken(normalizedData, ["receipt", "date"]) ??
      pickByToken(normalizedData, ["recipt", "date"]);

    deposits.push({
      id: i + 1,
      rawData,
      normalizedData,
      recordHash,
      isDuplicate: false,
      receiptNo: pickFirst(normalizedData, ["receipt_no", "receipt", "receipt_number", "voucher_number"]),
      utrNo: pickFirst(normalizedData, ["utr_no", "utr", "transaction_no", "utr_transaction_number"]),
      amount: parseAmount(pickFirst(normalizedData, ["amount", "amt"])),
      dateOfDeposit: parseDate(dateOfDepositRaw),
      dateOfReceipt: parseDate(dateOfReceiptRaw),
      depositorName: pickFirst(normalizedData, [
        "name_as_per_banks_statement",
        "name",
        "name_in_receipt",
        "depositor_name"
      ]),
      purpose: pickFirst(normalizedData, ["purpose"]),
      mailId: pickFirst(normalizedData, ["mail_id", "email", "email_id"]),
      mobile: pickFirst(normalizedData, ["mob_no_whats_app_no", "mobile", "mobile_number", "phone"]),
      address: pickFirst(normalizedData, ["address"]),
      pan: pickFirst(normalizedData, ["pan"])
    });
  }

  const countByHash = new Map<string, number>();
  for (const deposit of deposits) {
    countByHash.set(deposit.recordHash, (countByHash.get(deposit.recordHash) ?? 0) + 1);
  }
  for (const deposit of deposits) {
    deposit.isDuplicate = (countByHash.get(deposit.recordHash) ?? 0) > 1;
  }

  return {
    headings,
    normalizedMap,
    deposits,
    rowCount: rows.length
  };
}

export async function importDepositsFromBuffer(
  fileName: string,
  buffer: Buffer,
  options?: { persistFile?: boolean; savedPathOverride?: string }
) {
  if (!isSupportedImportFile(fileName)) {
    throw new Error("Only .xlsx, .xls, .xlsm, and .csv files are allowed");
  }

  const persistFile = options?.persistFile ?? false;
  let relativeSavedPath = options?.savedPathOverride ?? "";

  if (persistFile) {
    const uploadsDir = path.join(process.cwd(), "assets", "uploads");
    await mkdir(uploadsDir, { recursive: true });

    const safeName = `${Date.now()}-${randomUUID()}-${sanitizeFilename(fileName)}`;
    const absoluteSavedPath = path.join(uploadsDir, safeName);
    relativeSavedPath = path.join("assets", "uploads", safeName).replace(/\\/g, "/");
    await writeFile(absoluteSavedPath, buffer);
  }

  const parsed = parseWorkbook(buffer);
  const uploadedAt = new Date().toISOString();
  const batchId = randomUUID();

  await replaceCurrentUpload({
    batch: {
      id: batchId,
      filename: fileName,
      savedPath: relativeSavedPath,
      headings: parsed.headings,
      normalizedMap: parsed.normalizedMap,
      rowCount: parsed.rowCount,
      uploadedAt
    },
    deposits: parsed.deposits
  });

  return {
    batchId,
    rowsImported: parsed.rowCount,
    fileName,
    savedFile: relativeSavedPath,
    uploadedAt
  };
}
