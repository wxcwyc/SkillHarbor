import { NextResponse } from "next/server";

import { generatePortraitSlices } from "../../../../src/video/slices/service";
import { listPortraitSlices } from "../../../../src/video/slices/store";

export const runtime = "nodejs";

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const jobId = string(params.get("jobId"));
  const videoPortraitId = string(params.get("portraitId"));
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  return NextResponse.json({ slices: listPortraitSlices({ jobId, videoPortraitId }) });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const jobId = string(body?.jobId);
  const videoPortraitId = string(body?.videoPortraitId);
  if (!jobId || !videoPortraitId) return NextResponse.json({ error: "jobId and videoPortraitId are required" }, { status: 400 });
  try {
    const slices = generatePortraitSlices({ jobId, videoPortraitId });
    return NextResponse.json({ slices }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: "slice_generation_failed", message: error instanceof Error ? error.message : "Slice generation failed" }, { status: 409 });
  }
}
