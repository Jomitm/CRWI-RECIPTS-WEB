import { NextRequest, NextResponse } from "next/server";
import { isAdminSession } from "@/lib/admin";
import { getCurrentUploadInfo, getLiveSourceInfo } from "@/lib/localStore";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const authenticated = isAdminSession(request);
  if (!authenticated) {
    return NextResponse.json({ authenticated: false, currentUpload: null, liveSource: null });
  }

  const [currentUpload, liveSource] = await Promise.all([getCurrentUploadInfo(), getLiveSourceInfo()]);

  return NextResponse.json({
    authenticated: true,
    currentUpload: currentUpload
      ? {
          filename: currentUpload.filename,
          savedPath: currentUpload.savedPath,
          rowCount: currentUpload.rowCount,
          uploadedAt: currentUpload.uploadedAt
        }
      : null,
    liveSource
  });
}
