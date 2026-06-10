import { NextResponse } from "next/server";

import { buildVideoEditPlan } from "../../../../src/video/edit-plan";
import { createClipAssetsFromPlan } from "../../../../src/video/clip-asset-store";
import {
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
} from "../../../../src/video/job-store";
import { saveVideoEditPlan } from "../../../../src/video/plan-store";
import type { VideoAnalysisBundle, VideoObjective, VideoSource } from "../../../../src/video/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    bundle?: VideoAnalysisBundle;
    objective?: VideoObjective;
    targetPlatform?: VideoSource;
    keywords?: string;
    jobId?: string;
  } | null;

  if (!body?.bundle || !body.objective || !body.targetPlatform) {
    return NextResponse.json({ error: "Missing bundle, objective, or targetPlatform" }, { status: 400 });
  }

  const plan = buildVideoEditPlan(body.bundle, {
    objective: body.objective,
    targetPlatform: body.targetPlatform,
    keywords: body.keywords,
  });
  const existingJob =
    (body.jobId ? getVideoOpsJob(body.jobId) : null) ??
    findLatestVideoOpsJobForAsset(body.bundle.assetId) ??
    createVideoOpsJob({
      sourceAssetIds: [body.bundle.assetId],
      objective: body.objective,
      targetPlatform: body.targetPlatform,
      contentType: body.bundle.classification.contentType,
      status: "analyzed",
    });
  const savedPlan = saveVideoEditPlan(plan, { jobId: existingJob.id });
  const clipAssets = createClipAssetsFromPlan(savedPlan, { jobId: existingJob.id });
  const job = getVideoOpsJob(existingJob.id);

  return NextResponse.json({ plan: savedPlan, clipAssets, job });
}
