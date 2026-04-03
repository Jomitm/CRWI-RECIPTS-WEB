import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/rateLimit";
import { maskEmail, maskPhone, normalizeHeading } from "@/lib/format";
import { getClaimFlagsForDepositIds, searchDeposits } from "@/lib/localStore";
import { syncLiveSourceNow } from "@/lib/liveSourceSync";

export const runtime = "nodejs";

const searchSchema = z.object({
  filters: z
    .array(
      z.object({
        field: z.string().min(1),
        value: z.string().min(1)
      })
    )
    .min(1)
    .max(8)
});

function parseDate(value: string | null): string | null {
  if (!value) return null;
  const clean = value.trim();

  const dmy = clean.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }

  const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return clean;

  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function firstDateFromKeys(data: Record<string, string>, keys: string[]): string | null {
  for (const key of keys) {
    const val = data[key];
    const parsed = parseDate(val ?? null);
    if (parsed) return parsed;
  }
  return null;
}

function hasText(value: string | null): boolean {
  return Boolean(value && value.trim().length > 0);
}

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for") ?? "unknown";
    if (!rateLimit(`search:${ip}`, 40, 60_000)) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    try {
      await syncLiveSourceNow();
    } catch {
      // Continue using last successful dataset if live sync fails.
    }

    const json = await request.json();
    const parsed = searchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid search payload" }, { status: 400 });
    }

    const filters = parsed.data.filters.map((f) => ({
      field: normalizeHeading(f.field),
      value: f.value.trim()
    }));

    const rows = await searchDeposits(filters);
    const flags = await getClaimFlagsForDepositIds(rows.map((row) => row.id));

    const results = rows.map((row) => {
      const fallbackDepositDate = firstDateFromKeys(row.normalizedData, [
        "date_of_deposit",
        "date_of_deposit_cash_received",
        "date_of_cash_received",
        "cash_received_date",
        "deposit_date"
      ]);

      const fallbackReceiptDate = firstDateFromKeys(row.normalizedData, [
        "receipt_date",
        "recipt_date",
        "date_of_receipt"
      ]);

      const claimState = flags[row.id] ?? { claimed: false, issued: false };
      const hasPreFilledReceiptDetails =
        hasText(row.purpose) || hasText(row.mailId) || hasText(row.mobile) || hasText(row.address);
      const isClaimed = claimState.claimed || hasPreFilledReceiptDetails;
      const isIssued = claimState.issued || hasPreFilledReceiptDetails;

      return {
        id: row.id,
        receiptNo: row.receiptNo,
        utrNo: row.utrNo,
        amount: row.amount !== null && row.amount !== undefined ? String(row.amount) : null,
        dateOfDeposit: row.dateOfDeposit ?? fallbackDepositDate,
        dateOfReceipt: row.dateOfReceipt ?? fallbackReceiptDate,
        purpose: row.purpose,
        nameAsPerBankStatement: row.depositorName,
        emailMasked: maskEmail(row.mailId),
        mobileMasked: maskPhone(row.mobile),
        claimed: isClaimed ? "Yes" : "No",
        issued: isIssued ? "Yes" : "No"
      };
    });

    results.sort((a, b) => {
      const aEmpty = !a.dateOfReceipt || a.dateOfReceipt.trim() === "";
      const bEmpty = !b.dateOfReceipt || b.dateOfReceipt.trim() === "";
      if (aEmpty === bEmpty) return 0;
      return aEmpty ? -1 : 1;
    });

    return NextResponse.json({ results });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Search failed" },
      { status: 500 }
    );
  }
}
