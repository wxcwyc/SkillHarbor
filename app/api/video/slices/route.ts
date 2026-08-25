import { NextResponse } from "next/server";

import { generatePortraitSlices, updatePortraitSliceSelection } from "../../../../src/video/slices/service";
import { listPortraitSlices } from "../../../../src/video/slices/store";
import { computeSliceSetRevision } from "../../../../src/video/materialization/revision";

export const runtime = "nodejs";

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const jobId = string(params.get("jobId"));
  const videoPortraitId = string(params.get("portraitId"));
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  const slices = listPortraitSlices({ jobId, videoPortraitId });
  return NextResponse.json({ slices, sliceSetRevision: computeSliceSetRevision(slices) });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const jobId = string(body?.jobId);
  const videoPortraitId = string(body?.videoPortraitId);
  if (!jobId || !videoPortraitId) return NextResponse.json({ error: "jobId and videoPortraitId are required" }, { status: 400 });
  try {
    const slices = generatePortraitSlices({ jobId, videoPortraitId });
    return NextResponse.json({ slices, sliceSetRevision: computeSliceSetRevision(slices) }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: "slice_generation_failed", message: error instanceof Error ? error.message : "Slice generation failed" }, { status: 409 });
  }
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = string(body?.id);
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const payload = body ?? {};
  if (Object.keys(payload).some((key) => !["id", "enabled", "startMs", "endMs"].includes(key))) {
    return NextResponse.json({ error: "Slice update contains immutable fields" }, { status: 400 });
  }
  if (payload.enabled !== undefined && typeof payload.enabled !== "boolean") {
    return NextResponse.json({ error: "enabled must be boolean" }, { status: 400 });
  }
  if ((payload.startMs !== undefined && typeof payload.startMs !== "number") || (payload.endMs !== undefined && typeof payload.endMs !== "number")) {
    return NextResponse.json({ error: "Slice boundaries must be numbers" }, { status: 400 });
  }
  try {
    const slice = updatePortraitSliceSelection({
      id,
      enabled: payload.enabled as boolean | undefined,
      startMs: payload.startMs as number | undefined,
      endMs: payload.endMs as number | undefined,
    });
    if (!slice) throw new Error("Portrait slice disappeared during update");
    const slices = listPortraitSlices({
      jobId: slice.jobId,
      videoPortraitId: slice.videoPortraitId,
    });
    return NextResponse.json({ slice, sliceSetRevision: computeSliceSetRevision(slices) });
  } catch (error) {
    return NextResponse.json({ error: "slice_update_failed", message: error instanceof Error ? error.message : "Slice update failed" }, { status: 409 });
  }
}
