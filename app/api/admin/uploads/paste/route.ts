import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { importDepositsFromRows } from "@/lib/depositImport";
import { clearLiveSource } from "@/lib/localStore";

export const runtime = "nodejs";

const bodySchema = z.object({
  fileName: z.string().trim().min(1).max(200).optional(),
  rows: z.array(z.record(z.unknown())).min(1)
});

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);

    const json = await request.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "At least one row is required" }, { status: 400 });
    }

    const result = await importDepositsFromRows(parsed.data.rows, {
      fileName: parsed.data.fileName || "pasted-data.tsv",
      savedPathOverride: "manual:paste"
    });

    await clearLiveSource();

    return NextResponse.json({
      success: true,
      ...result
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paste import failed";
    const status = message.includes("Unauthorized")
      ? 401
      : message.includes("required") || message.includes("No data rows")
        ? 400
        : 500;

    return NextResponse.json({ error: message }, { status });
  }
}
