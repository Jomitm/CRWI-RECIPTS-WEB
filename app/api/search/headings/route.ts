import { NextResponse } from "next/server";
import { getCurrentFields } from "@/lib/localStore";
import { syncLiveSourceNow } from "@/lib/liveSourceSync";

export const runtime = "nodejs";

const defaultFields = [
  { label: "Receipt No", field: "receipt_no" },
  { label: "UTR / Transaction No", field: "utr_no" },
  { label: "Date of Deposit", field: "date_of_deposit" },
  { label: "Amount", field: "amount" },
  { label: "Name as per Bank Statement", field: "name_as_per_banks_statement" }
];

type SearchField = { label: string; field: string };

function shouldExclude(field: string, label: string): boolean {
  const f = field.toLowerCase().trim();
  const l = label.toLowerCase().trim();
  const joined = `${f} ${l}`;

  if (!f || !l) return true;
  if (f === "empty" || l === "empty") return true;
  if (f === "title" || f === "tit" || l === "title" || l === "tit") return true;
  if (f === "sl_no" || f === "slno" || l === "sl no" || l === "sl.no") return true;
  if (f.includes("no_to_word") || l.includes("no to word")) return true;
  if (f.includes("tally_entry") || l.includes("tally entry")) return true;
  if (/date.*(chq|cheque|chque)/i.test(joined)) return true;

  return false;
}

function priority(field: string, label: string): number {
  const f = field.toLowerCase();
  const l = label.toLowerCase();
  const text = `${f} ${l}`;

  if (text.includes("name as per bank") || f.includes("name_as_per_banks_statement")) return 0;
  if (text.includes("utr") || text.includes("transaction")) return 1;
  if (text.includes("voucher")) return 2;
  return 10;
}

function cleanAndOrderFields(fields: SearchField[]): SearchField[] {
  const seen = new Set<string>();

  return fields
    .filter((item) => !shouldExclude(item.field, item.label))
    .filter((item) => {
      if (seen.has(item.field)) return false;
      seen.add(item.field);
      return true;
    })
    .map((item, index) => ({ ...item, __index: index, __priority: priority(item.field, item.label) }))
    .sort((a, b) => (a.__priority === b.__priority ? a.__index - b.__index : a.__priority - b.__priority))
    .map(({ __index, __priority, ...item }) => item);
}

export async function GET() {
  try {
    try {
      await syncLiveSourceNow();
    } catch {
      // Continue using last successful dataset if live sync fails.
    }

    const rawFields = await getCurrentFields(defaultFields);
    const fields = cleanAndOrderFields(rawFields);
    return NextResponse.json({ fields: fields.length > 0 ? fields : defaultFields });
  } catch {
    return NextResponse.json({ fields: defaultFields });
  }
}
