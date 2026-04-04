import { unlink } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { clearCurrentUpload } from "@/lib/localStore";

export const runtime = "nodejs";

function resolveUploadTarget(savedPath: string): { target: string; root: string } | null {
  if (savedPath.startsWith("assets/uploads/")) {
    return {
      target: path.resolve(process.cwd(), savedPath),
      root: path.resolve(process.cwd(), "assets", "uploads")
    };
  }

  if (savedPath.startsWith("tmp/crewi-uploads/")) {
    return {
      target: path.resolve("/", savedPath),
      root: path.resolve("/tmp", "crewi-uploads")
    };
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);

    const previous = await clearCurrentUpload();

    if (previous?.savedPath) {
      const resolved = resolveUploadTarget(previous.savedPath);
      if (resolved && resolved.target.startsWith(resolved.root)) {
        await unlink(resolved.target).catch(() => {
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
