import { NextResponse } from "next/server";

import { listClipAssets } from "../../../../src/video/clip-asset-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const assetId = searchParams.get("assetId")?.trim();
  const jobId = searchParams.get("jobId")?.trim();
  const domainKey = searchParams.get("domainKey")?.trim();
  const contentType = searchParams.get("contentType")?.trim();

  return NextResponse.json({
    clipAssets: listClipAssets({ assetId, jobId, domainKey, contentType }),
  });
}
