import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireAdmin } from "@/lib/admin";
import { listClaims } from "@/lib/googleClaimsStore";

export const runtime = "nodejs";

type ExportRow = {
  id: number;
  deposit_id: number;
  status: string;
  name_in_receipt: string;
  email: string;
  mobile: string;
  address: string;
  receipt_no: string | null;
  utr_no: string | null;
  amount: string | null;
  date_of_deposit: string | null;
  admin_remark: string | null;
  created_at: string;
  reviewed_at: string | null;
};

function toExportRecords(rows: ExportRow[]) {
  return rows.map((row) => ({
    "Claim ID": row.id,
    "Deposit ID": row.deposit_id,
    Status: row.status,
    "Name In Receipt": row.name_in_receipt,
    Email: row.email,
    Mobile: row.mobile,
    Address: row.address,
    "Receipt No": row.receipt_no ?? "",
    "UTR No": row.utr_no ?? "",
    Amount: row.amount ?? "",
    "Date of Deposit": row.date_of_deposit ?? "",
    Remark: row.admin_remark ?? "",
    "Created At": row.created_at,
    "Reviewed At": row.reviewed_at ?? ""
  }));
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function makeCsv(records: Record<string, unknown>[]): string {
  if (records.length === 0) {
    return "Claim ID,Deposit ID,Status,Name In Receipt,Email,Mobile,Address,Receipt No,UTR No,Amount,Date of Deposit,Remark,Created At,Reviewed At\n";
  }

  const headers = Object.keys(records[0]);
  const lines = [headers.join(",")];

  for (const record of records) {
    lines.push(headers.map((header) => escapeCsv(record[header])).join(","));
  }

  return `${lines.join("\n")}\n`;
}

function timestampLabel() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);

    const format = (request.nextUrl.searchParams.get("format") ?? "csv").toLowerCase();
    const status = request.nextUrl.searchParams.get("status");
    const search = request.nextUrl.searchParams.get("q");

    const rows = (await listClaims(status, search)) as ExportRow[];
    const records = toExportRecords(rows);

    if (format === "xlsx" || format === "excel") {
      const worksheet = XLSX.utils.json_to_sheet(records);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "ClaimQueue");
      const fileBuffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

      return new NextResponse(fileBuffer, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename=claim-queue-${timestampLabel()}.xlsx`,
          "Cache-Control": "no-store"
        }
      });
    }

    const csv = makeCsv(records);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename=claim-queue-${timestampLabel()}.csv`,
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to export claims";
    const status = message.includes("Unauthorized") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

