import { NextResponse } from "next/server";

import { generateVideoPortrait, VideoPortraitServiceError } from "../../../../src/video/portrait/service";
import { listVideoPortraits } from "../../../../src/video/portrait/store";
import { refreshVideoPortraitStaleness } from "../../../../src/video/portrait/staleness";

export const runtime = "nodejs";

function optionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const jobId = optionalString(searchParams.get("jobId"));
  const sourceAssetId = optionalString(searchParams.get("assetId"));
  if (!jobId && !sourceAssetId) {
    return NextResponse.json({ error: "Portrait association filter is required" }, { status: 400 });
  }
  const portraits = listVideoPortraits({ jobId, sourceAssetId })
    .map((portrait) => refreshVideoPortraitStaleness(portrait.id) ?? portrait);
  return NextResponse.json({ portraits });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const jobId = optionalString(body?.jobId);
  const analysisBundleIds = Array.isArray(body?.analysisBundleIds)
    ? body.analysisBundleIds.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : undefined;
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  try {
    const portrait = await generateVideoPortrait({ jobId, analysisBundleIds });
    return NextResponse.json({ portrait }, { status: 201 });
  } catch (error) {
    if (error instanceof VideoPortraitServiceError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "portrait_generation_failed", message: error instanceof Error ? error.message : "Portrait generation failed" }, { status: 500 });
  }
}
