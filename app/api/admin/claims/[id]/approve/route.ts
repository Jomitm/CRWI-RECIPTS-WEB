import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { reviewClaim } from "@/lib/googleClaimsStore";

export const runtime = "nodejs";

const payloadSchema = z.object({
  remark: z.string().max(300).optional()
});

export async function POST(request: NextRequest, context: { params: { id: string } }) {
  try {
    await requireAdmin(request);
    const claimId = Number(context.params.id);

    if (!Number.isInteger(claimId) || claimId <= 0) {
      return NextResponse.json({ error: "Invalid claim id" }, { status: 400 });
    }

    const parsed = payloadSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const updated = await reviewClaim(claimId, "approved", parsed.data.remark ?? null);
    if (!updated) {
      return NextResponse.json(
        { error: "Claim not found or already reviewed" },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to approve claim" },
      { status: 500 }
    );
  }
}

