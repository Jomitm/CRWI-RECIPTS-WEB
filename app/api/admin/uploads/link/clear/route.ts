import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { clearLiveSource } from "@/lib/localStore";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);
    await clearLiveSource();
    return NextResponse.json({ success: true, message: "Live link removed." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to remove live link";
    const status = message.includes("Unauthorized") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
