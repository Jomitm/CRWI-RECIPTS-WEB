import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { getLiveSourceInfo, setLiveSource } from "@/lib/localStore";
import { syncLiveSourceNow } from "@/lib/liveSourceSync";

export const runtime = "nodejs";

const bodySchema = z.object({
  sourceUrl: z.string().url().min(1)
});

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);

    const json = await request.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid OneDrive link is required" }, { status: 400 });
    }

    await setLiveSource(parsed.data.sourceUrl);

    let message = "Live link connected. Data will sync from this link.";
    let synced = true;

    try {
      await syncLiveSourceNow();
    } catch (syncError) {
      synced = false;
      message =
        syncError instanceof Error
          ? `Live link saved, but sync failed: ${syncError.message}`
          : "Live link saved, but sync failed.";
    }

    const liveSource = await getLiveSourceInfo();

    return NextResponse.json({
      success: true,
      synced,
      message,
      liveSource
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Live link setup failed";
    const status = message.includes("Unauthorized") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
