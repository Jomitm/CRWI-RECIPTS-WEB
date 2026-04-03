import { NextResponse } from "next/server";
import { getCurrentFields } from "@/lib/localStore";

export const runtime = "nodejs";

const defaultFields = [
  { label: "Receipt No", field: "receipt_no" },
  { label: "UTR / Transaction No", field: "utr_no" },
  { label: "Date of Deposit", field: "date_of_deposit" },
  { label: "Amount", field: "amount" },
  { label: "Name as per Bank Statement", field: "name_as_per_banks_statement" }
];

type SearchField = { label: string; field: string };

function cleanAndOrderFields(fields: SearchField[]): SearchField[] {
  const seen = new Set<string>();

  return fields
    .filter((item) => item.field && item.label)
    .filter((item) => item.field.toLowerCase().trim() !== "empty")
    .filter((item) => {
      if (seen.has(item.field)) return false;
      seen.add(item.field);
      return true;
    });
}

export async function GET() {
  try {
    const rawFields = await getCurrentFields(defaultFields);
    const fields = cleanAndOrderFields(rawFields);
    return NextResponse.json({ fields: fields.length > 0 ? fields : defaultFields });
  } catch {
    return NextResponse.json({ fields: defaultFields });
  }
}
