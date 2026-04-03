import { createSign } from "node:crypto";
import { getDepositSourceForClaim } from "@/lib/localStore";

type ClaimStatus = "pending" | "approved" | "rejected";

type ClaimListRow = {
  id: number;
  deposit_id: number;
  name_in_receipt: string;
  address: string;
  email: string;
  mobile: string;
  status: ClaimStatus;
  admin_remark: string | null;
  created_at: string;
  reviewed_at: string | null;
  receipt_no: string | null;
  utr_no: string | null;
  amount: string | null;
  date_of_deposit: string | null;
};

type StoredSheetClaim = {
  rowNumber: number;
  values: string[];
  parsed: ClaimListRow;
};

const CLAIM_COLUMNS = [
  "claim_id",
  "deposit_id",
  "name_in_receipt",
  "address",
  "email",
  "mobile",
  "status",
  "admin_remark",
  "created_at",
  "reviewed_at",
  "receipt_no",
  "utr_no",
  "amount",
  "date_of_deposit"
] as const;

const CLAIM_COLUMN_INDEX: Record<(typeof CLAIM_COLUMNS)[number], number> = CLAIM_COLUMNS.reduce(
  (acc, column, index) => {
    acc[column] = index;
    return acc;
  },
  {} as Record<(typeof CLAIM_COLUMNS)[number], number>
);

let accessTokenCache: { token: string; expiresAt: number } | null = null;
let sheetEnsurePromise: Promise<void> | null = null;

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

function sheetName(): string {
  return (process.env.GOOGLE_SHEETS_CLAIMS_TAB ?? "Claims").trim() || "Claims";
}

function quotedSheetName(): string {
  return `'${sheetName().replace(/'/g, "''")}'`;
}

function spreadsheetId(): string {
  return requiredEnv("GOOGLE_SHEETS_SPREADSHEET_ID");
}

function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, "\n");
}

function base64UrlEncode(input: Buffer | string): string {
  const data = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return data
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function statusFromValue(value: string): ClaimStatus {
  const normalized = value.trim().toLowerCase();
  if (normalized === "approved") return "approved";
  if (normalized === "rejected") return "rejected";
  return "pending";
}

function asNullable(value: string | undefined): string | null {
  const clean = (value ?? "").trim();
  return clean.length > 0 ? clean : null;
}

async function fetchAccessToken(): Promise<string> {
  const now = Date.now();
  if (accessTokenCache && accessTokenCache.expiresAt - 60_000 > now) {
    return accessTokenCache.token;
  }

  const serviceEmail = requiredEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL");
  const privateKey = normalizePrivateKey(requiredEnv("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY"));
  const tokenUri = "https://oauth2.googleapis.com/token";
  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: serviceEmail,
      sub: serviceEmail,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: tokenUri,
      iat,
      exp
    })
  );

  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${header}.${payload}.${signature}`;

  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to get Google access token: ${response.status} ${body}`);
  }

  const data = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error("Google token response did not include access_token");
  }

  const expiresIn = Number(data.expires_in ?? 3600);
  accessTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(300, expiresIn) * 1000
  };

  return data.access_token;
}

function valuesApiUrl(range: string): string {
  return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId())}/values/${encodeURIComponent(range)}`;
}

async function sheetsRequest(
  method: "GET" | "PUT" | "POST",
  range: string,
  input?: {
    body?: Record<string, unknown>;
    query?: Record<string, string>;
    append?: boolean;
  }
): Promise<{ values?: string[][] }> {
  const token = await fetchAccessToken();
  const baseUrl = valuesApiUrl(range);
  const url = new URL(input?.append ? `${baseUrl}:append` : baseUrl);
  if (input?.query) {
    for (const [key, value] of Object.entries(input.query)) {
      url.searchParams.set(key, value);
    }
  }

  const response = await fetch(url.toString(), {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: input?.body ? JSON.stringify(input.body) : undefined
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Google Sheets request failed: ${response.status} ${body}`);
  }

  return (await response.json().catch(() => ({}))) as { values?: string[][] };
}

async function ensureClaimsSheetExists(): Promise<void> {
  if (sheetEnsurePromise) {
    await sheetEnsurePromise;
    return;
  }

  sheetEnsurePromise = (async () => {
    const token = await fetchAccessToken();

    const getUrl = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId())}`);
    getUrl.searchParams.set("fields", "sheets.properties.title");

    const getResponse = await fetch(getUrl.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!getResponse.ok) {
      const body = await getResponse.text();
      throw new Error(`Google Sheets request failed: ${getResponse.status} ${body}`);
    }

    const getData = (await getResponse.json()) as {
      sheets?: Array<{ properties?: { title?: string } }>;
    };

    const titles = new Set((getData.sheets ?? []).map((s) => s.properties?.title ?? ""));
    if (titles.has(sheetName())) {
      return;
    }

    const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId())}:batchUpdate`;
    const batchResponse = await fetch(batchUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: sheetName()
              }
            }
          }
        ]
      })
    });

    if (!batchResponse.ok) {
      const body = await batchResponse.text();
      if (!body.toLowerCase().includes("already exists")) {
        throw new Error(`Google Sheets request failed: ${batchResponse.status} ${body}`);
      }
    }
  })();

  try {
    await sheetEnsurePromise;
  } catch (error) {
    sheetEnsurePromise = null;
    throw error;
  }
}

function isRangeParseError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("Unable to parse range");
}

function fullSheetRange(fromRow: number): string {
  return `${quotedSheetName()}!A${fromRow}:N`;
}

function fixedRowRange(row: number): string {
  return `${quotedSheetName()}!A${row}:N${row}`;
}

function padToColumnCount(values: string[]): string[] {
  const next = values.slice(0, CLAIM_COLUMNS.length);
  while (next.length < CLAIM_COLUMNS.length) {
    next.push("");
  }
  return next;
}

function parseClaimRow(rowNumber: number, values: string[]): StoredSheetClaim | null {
  const claimId = Number(values[CLAIM_COLUMN_INDEX.claim_id]);
  const depositId = Number(values[CLAIM_COLUMN_INDEX.deposit_id]);
  if (!Number.isInteger(claimId) || claimId <= 0 || !Number.isInteger(depositId) || depositId <= 0) {
    return null;
  }

  const row: ClaimListRow = {
    id: claimId,
    deposit_id: depositId,
    name_in_receipt: values[CLAIM_COLUMN_INDEX.name_in_receipt] ?? "",
    address: values[CLAIM_COLUMN_INDEX.address] ?? "",
    email: values[CLAIM_COLUMN_INDEX.email] ?? "",
    mobile: values[CLAIM_COLUMN_INDEX.mobile] ?? "",
    status: statusFromValue(values[CLAIM_COLUMN_INDEX.status] ?? "pending"),
    admin_remark: asNullable(values[CLAIM_COLUMN_INDEX.admin_remark]),
    created_at: values[CLAIM_COLUMN_INDEX.created_at] ?? "",
    reviewed_at: asNullable(values[CLAIM_COLUMN_INDEX.reviewed_at]),
    receipt_no: asNullable(values[CLAIM_COLUMN_INDEX.receipt_no]),
    utr_no: asNullable(values[CLAIM_COLUMN_INDEX.utr_no]),
    amount: asNullable(values[CLAIM_COLUMN_INDEX.amount]),
    date_of_deposit: asNullable(values[CLAIM_COLUMN_INDEX.date_of_deposit])
  };

  return { rowNumber, values, parsed: row };
}

async function ensureHeader(): Promise<void> {
  const headerRange = `${quotedSheetName()}!A1:N1`;
  let response: { values?: string[][] };

  try {
    response = await sheetsRequest("GET", headerRange);
  } catch (error) {
    if (!isRangeParseError(error)) {
      throw error;
    }
    await ensureClaimsSheetExists();
    response = await sheetsRequest("GET", headerRange);
  }

  const current = response.values?.[0] ?? [];
  const matches =
    current.length >= CLAIM_COLUMNS.length &&
    CLAIM_COLUMNS.every((column, index) => (current[index] ?? "").trim() === column);

  if (!matches) {
    await sheetsRequest("PUT", headerRange, {
      query: { valueInputOption: "RAW" },
      body: {
        majorDimension: "ROWS",
        values: [Array.from(CLAIM_COLUMNS)]
      }
    });
  }
}

async function getAllClaimsFromSheet(): Promise<StoredSheetClaim[]> {
  await ensureHeader();
  const response = await sheetsRequest("GET", fullSheetRange(2), {
    query: { majorDimension: "ROWS" }
  });

  const rows = response.values ?? [];
  const parsed: StoredSheetClaim[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const rowNumber = i + 2;
    const padded = padToColumnCount(rows[i] ?? []);
    const parsedRow = parseClaimRow(rowNumber, padded);
    if (parsedRow) {
      parsed.push(parsedRow);
    }
  }

  return parsed;
}

function compareByCreatedAtDesc(a: ClaimListRow, b: ClaimListRow): number {
  const aTime = Date.parse(a.created_at);
  const bTime = Date.parse(b.created_at);
  if (!Number.isNaN(aTime) && !Number.isNaN(bTime)) {
    return bTime - aTime;
  }
  return b.id - a.id;
}

export async function getClaimFlagsForDepositIds(depositIds: number[]) {
  const flags: Record<number, { claimed: boolean; issued: boolean }> = {};
  if (depositIds.length === 0) return flags;

  for (const id of depositIds) {
    flags[id] = { claimed: false, issued: false };
  }

  const claims = await getAllClaimsFromSheet();
  const wanted = new Set(depositIds);

  for (const claim of claims) {
    if (!wanted.has(claim.parsed.deposit_id)) continue;
    const current = flags[claim.parsed.deposit_id] ?? { claimed: false, issued: false };
    current.claimed = true;
    if (claim.parsed.status === "approved") {
      current.issued = true;
    }
    flags[claim.parsed.deposit_id] = current;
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
  const deposit = await getDepositSourceForClaim(input.depositId);
  if (!deposit) {
    return { ok: false, code: "NOT_FOUND" };
  }

  const claims = await getAllClaimsFromSheet();
  const hasPending = claims.some(
    (row) => row.parsed.deposit_id === input.depositId && row.parsed.status === "pending"
  );
  if (hasPending) {
    return { ok: false, code: "DUPLICATE" };
  }

  const nextId = claims.reduce((max, row) => (row.parsed.id > max ? row.parsed.id : max), 0) + 1;
  const nowIso = new Date().toISOString();

  await sheetsRequest("POST", `${quotedSheetName()}!A:N`, {
    append: true,
    query: { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" },
    body: {
      majorDimension: "ROWS",
      values: [
        [
          String(nextId),
          String(input.depositId),
          input.nameInReceipt,
          input.address,
          input.email,
          input.mobile,
          "pending",
          "",
          nowIso,
          "",
          deposit.receipt_no ?? "",
          deposit.utr_no ?? "",
          deposit.amount ?? "",
          deposit.date_of_deposit ?? ""
        ]
      ]
    }
  });

  return { ok: true };
}

export async function listClaims(status: string | null, q: string | null): Promise<ClaimListRow[]> {
  const claims = (await getAllClaimsFromSheet()).map((row) => row.parsed);

  const statusNormalized = (status ?? "").trim().toLowerCase();
  const filteredByStatus =
    statusNormalized.length === 0 ? claims : claims.filter((row) => row.status === statusNormalized);

  const search = (q ?? "").trim().toLowerCase();
  const filtered =
    search.length === 0
      ? filteredByStatus
      : filteredByStatus.filter((row) => {
          return (
            row.name_in_receipt.toLowerCase().includes(search) ||
            row.email.toLowerCase().includes(search) ||
            (row.receipt_no ?? "").toLowerCase().includes(search) ||
            (row.utr_no ?? "").toLowerCase().includes(search)
          );
        });

  return filtered.sort(compareByCreatedAtDesc);
}

export async function reviewClaim(
  claimId: number,
  nextStatus: "approved" | "rejected",
  remark: string | null
): Promise<boolean> {
  const claims = await getAllClaimsFromSheet();
  const target = claims.find((row) => row.parsed.id === claimId);

  if (!target || target.parsed.status !== "pending") {
    return false;
  }

  const nextValues = padToColumnCount(target.values);
  nextValues[CLAIM_COLUMN_INDEX.status] = nextStatus;
  nextValues[CLAIM_COLUMN_INDEX.admin_remark] = remark ?? "";
  nextValues[CLAIM_COLUMN_INDEX.reviewed_at] = new Date().toISOString();

  await sheetsRequest("PUT", fixedRowRange(target.rowNumber), {
    query: { valueInputOption: "RAW" },
    body: {
      majorDimension: "ROWS",
      values: [nextValues]
    }
  });

  return true;
}



