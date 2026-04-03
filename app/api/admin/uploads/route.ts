import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { importDepositsFromBuffer } from "@/lib/depositImport";
import { clearLiveSource } from "@/lib/localStore";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);

    const form = await request.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Upload file is required" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await importDepositsFromBuffer(file.name, buffer, {
      persistFile: false,
      savedPathOverride: "local:current-batch"
    });
    await clearLiveSource();

    return NextResponse.json({
      success: true,
      ...result
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed";
    const status = message.includes("Unauthorized")
      ? 401
      : message.includes("allowed") || message.includes("No worksheet") || message.includes("No data rows")
        ? 400
        : 500;

    return NextResponse.json({ error: message }, { status });
  }
}

