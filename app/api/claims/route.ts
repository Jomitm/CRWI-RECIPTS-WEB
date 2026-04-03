import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/rateLimit";
import { createClaim } from "@/lib/localStore";

export const runtime = "nodejs";

const claimSchema = z.object({
  depositId: z.number().int().positive(),
  nameInReceipt: z.string().min(2).max(150),
  address: z.string().min(5).max(300),
  email: z.string().email().max(150),
  mobile: z.string().min(8).max(20),
  website: z.string().optional()
});

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for") ?? "unknown";
    if (!rateLimit(`claim:${ip}`, 20, 60_000)) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const parsed = claimSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid claim payload" }, { status: 400 });
    }

    if ((parsed.data.website ?? "").trim().length > 0) {
      return NextResponse.json({ error: "Bot detected" }, { status: 400 });
    }

    const result = await createClaim({
      depositId: parsed.data.depositId,
      nameInReceipt: parsed.data.nameInReceipt,
      address: parsed.data.address,
      email: parsed.data.email,
      mobile: parsed.data.mobile
    });

    if (!result.ok && result.code === "NOT_FOUND") {
      return NextResponse.json({ error: "Deposit record not found" }, { status: 404 });
    }

    if (!result.ok && result.code === "DUPLICATE") {
      return NextResponse.json({ error: "A claim is already submitted for this record" }, { status: 409 });
    }

    return NextResponse.json({ success: true, message: "Claim submitted for admin review" });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to submit claim" },
      { status: 500 }
    );
  }
}
