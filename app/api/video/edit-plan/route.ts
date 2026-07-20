import { NextResponse } from "next/server";

import { requestProviderStructuredJson } from "../../../../src/llm/provider";
import { buildVideoEditPlanWithRefinement } from "../../../../src/video/edit-plan";
import { createClipAssetsFromPlan } from "../../../../src/video/clip-asset-store";
import { getVideoOpsJob, updateVideoOpsJob } from "../../../../src/video/job-store";
import { saveVideoEditPlan } from "../../../../src/video/plan-store";
import { getStoredVideoAnalysisBundle } from "../../../../src/video/analysis-store";
import { listVideoPortraits } from "../../../../src/video/portrait/store";
import { refreshVideoPortraitStaleness } from "../../../../src/video/portrait/staleness";
import type { VideoObjective, VideoSource } from "../../../../src/video/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    objective?: VideoObjective;
    targetPlatform?: VideoSource;
    keywords?: string;
    jobId?: string;
    fallbackMode?: string;
  } | null;

  if (body?.fallbackMode !== undefined && body.fallbackMode !== "uniform_summary") {
    return NextResponse.json({ error: "Unsupported fallbackMode" }, { status: 400 });
  }
  if (!body?.jobId || !body.objective || !body.targetPlatform) {
    return NextResponse.json({ error: "Missing jobId, objective, or targetPlatform" }, { status: 400 });
  }
  const existingJob = getVideoOpsJob(body.jobId);
  if (!existingJob) return NextResponse.json({ error: "VideoOps job not found" }, { status: 404 });
  const portrait = listVideoPortraits({ jobId: existingJob.id })
    .map((item) => refreshVideoPortraitStaleness(item.id) ?? item)
    .find((item) => item.status === "confirmed");
  if (!portrait) {
    return NextResponse.json({ error: "portrait_confirmation_required" }, { status: 409 });
  }
  if (portrait.sourceAssetIds.length !== 1) {
    return NextResponse.json({ error: "multi_source_portrait_not_supported" }, { status: 409 });
  }
  const assetId = portrait.sourceAssetIds[0]!;
  if (!existingJob.sourceAssetIds.includes(assetId)) {
    return NextResponse.json({ error: "portrait_source_outside_job" }, { status: 422 });
  }
  const storedBundle = portrait.analysisBundleIds
    .map((id) => getStoredVideoAnalysisBundle(id))
    .find((bundle) => bundle?.assetId === assetId);
  if (!storedBundle) return NextResponse.json({ error: "portrait_analysis_missing" }, { status: 409 });
  const bundle = {
    ...storedBundle,
    classification: {
      ...storedBundle.classification,
      contentType: portrait.contentIdentity.contentType,
      confidence: portrait.contentIdentity.confidence,
    },
    riskSignals: [...new Set([...storedBundle.riskSignals, ...portrait.risks])],
  };

  const builtPlan = await buildVideoEditPlanWithRefinement(
    bundle,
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
  const plan = {
    ...builtPlan,
    sourcePortraitId: portrait.id,
    sourcePortraitVersion: portrait.version,
  };
  updateVideoOpsJob(existingJob.id, {
    objective: body.objective,
    targetPlatform: body.targetPlatform,
    contentType: portrait.contentIdentity.contentType,
  });
  const savedPlan = saveVideoEditPlan(plan, { jobId: existingJob.id });
  const clipAssets = savedPlan.status === "ready"
    ? createClipAssetsFromPlan(savedPlan, { jobId: existingJob.id })
    : [];
  const job = getVideoOpsJob(existingJob.id);

  return NextResponse.json({ plan: savedPlan, clipAssets, job });
}
