import { NextResponse } from "next/server";
import { getVideoAnalysisBundle } from "../../../../src/video/analysis-store";
import { getVideoOpsJob, updateVideoOpsJob } from "../../../../src/video/job-store";
import { getVideoJobContext } from "../../../../src/video/context/store";
import { buildVideoPortrait } from "../../../../src/video/portrait/service";
import { getLatestVideoPortraitForJob, saveVideoPortrait } from "../../../../src/video/portrait/store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { jobId?: string } | null;
  if (!body?.jobId) return NextResponse.json({ error: "Missing jobId" }, { status: 400 });
  const job = getVideoOpsJob(body.jobId);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const bundle = job.sourceAssetIds.map(getVideoAnalysisBundle).find(Boolean);
  if (!bundle) return NextResponse.json({ error: "Analysis not found" }, { status: 409 });
  const previous = getLatestVideoPortraitForJob(job.id);
  const userContext = getVideoJobContext(job.id);
  const portrait = saveVideoPortrait(buildVideoPortrait({
    jobId: job.id,
    version: (previous?.version ?? 0) + 1,
    bundle: {
      ...bundle,
      classification: { ...bundle.classification, contentType: job.contentType },
    },
    userContext: userContext ? {
      entityLabel: userContext.entityLabel,
      backgroundText: userContext.backgroundText,
      trustedText: userContext.trustedText,
    } : undefined,
  }));
  updateVideoOpsJob(job.id, {
    status: "portrait_ready",
    portraitIds: [...(job.portraitIds ?? []), portrait.id],
  });
  return NextResponse.json({ portrait });
}

export async function GET(request: Request) {
  const jobId = new URL(request.url).searchParams.get("jobId");
  if (!jobId) return NextResponse.json({ error: "Missing jobId" }, { status: 400 });
  const portrait = getLatestVideoPortraitForJob(jobId);
  if (!portrait) return NextResponse.json({ error: "Portrait not found" }, { status: 404 });
  return NextResponse.json({ portrait });
}
