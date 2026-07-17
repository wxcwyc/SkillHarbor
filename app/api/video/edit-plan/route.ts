import { NextResponse } from "next/server";

import { requestProviderStructuredJson } from "../../../../src/llm/provider";
import { buildVideoEditPlanWithRefinement } from "../../../../src/video/edit-plan";
import { createClipAssetsFromPlan } from "../../../../src/video/clip-asset-store";
import {
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
  updateVideoOpsJob,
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
    fallbackMode?: string;
  } | null;

  if (!body?.bundle || !body.objective || !body.targetPlatform) {
    return NextResponse.json({ error: "Missing bundle, objective, or targetPlatform" }, { status: 400 });
  }
  if (body.fallbackMode !== undefined && body.fallbackMode !== "uniform_summary") {
    return NextResponse.json({ error: "Unsupported fallbackMode" }, { status: 400 });
  }

  const plan = await buildVideoEditPlanWithRefinement(
    body.bundle,
    {
      objective: body.objective,
      targetPlatform: body.targetPlatform,
      keywords: body.keywords,
      fallbackMode: body.fallbackMode,
    },
    {
      requestStructuredJson: async <T>(input: unknown, systemPrompt: string, usageSource: string) => {
        const result = await requestProviderStructuredJson<T>(input, {
          systemPrompt,
          usageSource,
          enableApiKeyFallback: true,
        });
        return { ok: result.ok, data: result.data, error: result.error };
      },
    }
  );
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
  updateVideoOpsJob(existingJob.id, {
    objective: body.objective,
    targetPlatform: body.targetPlatform,
    contentType: body.bundle.classification.contentType,
  });
  const savedPlan = saveVideoEditPlan(plan, { jobId: existingJob.id });
  const clipAssets = savedPlan.status === "ready"
    ? createClipAssetsFromPlan(savedPlan, { jobId: existingJob.id })
    : [];
  const job = getVideoOpsJob(existingJob.id);

  return NextResponse.json({ plan: savedPlan, clipAssets, job });
}
