import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { listClaims } from "@/lib/googleClaimsStore";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);

    const status = request.nextUrl.searchParams.get("status");
    const search = request.nextUrl.searchParams.get("q");
    const claims = await listClaims(status, search);

    return NextResponse.json({ claims });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list claims" },
      { status: 500 }
    );
  }
}

