import { NextResponse } from "next/server";

import { getVideoAsset, listVideoAssets } from "../../../../src/video/asset-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const assetId = searchParams.get("assetId")?.trim();

  if (!assetId) {
    return NextResponse.json({ assets: listVideoAssets() });
  }

  const asset = getVideoAsset(assetId);
  if (!asset) {
    return NextResponse.json({ error: "Video asset not found" }, { status: 404 });
  }

  return NextResponse.json({ asset });
}
