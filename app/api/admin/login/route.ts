import { NextRequest, NextResponse } from "next/server";
import { isValidAdminPassword, setAdminSession } from "@/lib/admin";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { password?: string };
    const password = body.password ?? "";

    if (!isValidAdminPassword(password)) {
      return NextResponse.json({ error: "Invalid admin password" }, { status: 401 });
    }

    const response = NextResponse.json({ success: true });
    setAdminSession(response);
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Login failed" },
      { status: 500 }
    );
  }
}
