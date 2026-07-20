import { NextResponse } from "next/server";
import { getVideoOpsJob, updateVideoOpsJob } from "../../../../../src/video/job-store";
import type { VideoContentType, VideoObjective, VideoSource } from "../../../../../src/video/types";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const id = decodeURIComponent(jobId);
  const current = getVideoOpsJob(id);
  if (!current) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const body = await request.json().catch(() => null) as Partial<{
    contentType: VideoContentType;
    objective: VideoObjective;
    targetPlatform: VideoSource;
  }> | null;
  const job = updateVideoOpsJob(id, {
    contentType: body?.contentType ?? current.contentType,
    objective: body?.objective ?? current.objective,
    targetPlatform: body?.targetPlatform ?? current.targetPlatform,
  });
  return NextResponse.json({ job });
}
