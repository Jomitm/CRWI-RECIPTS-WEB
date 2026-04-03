import { unlink } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { clearCurrentUpload } from "@/lib/localStore";

export const runtime = "nodejs";

function isLocalUploadPath(savedPath: string): boolean {
  return savedPath.startsWith("assets/uploads/");
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);

    const previous = await clearCurrentUpload();

    if (previous?.savedPath && isLocalUploadPath(previous.savedPath)) {
      const uploadRoot = path.resolve(process.cwd(), "assets", "uploads");
      const target = path.resolve(process.cwd(), previous.savedPath);
      if (target.startsWith(uploadRoot)) {
        await unlink(target).catch(() => {
          // Ignore if already deleted or unavailable.
        });
      }
    }

    return NextResponse.json({ success: true, message: "Uploaded file/data removed." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to remove uploaded file/data";
    const status = message.includes("Unauthorized") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
