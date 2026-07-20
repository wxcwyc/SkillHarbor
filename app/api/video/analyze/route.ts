import { NextResponse } from "next/server";

import { analyzeVideoAsset } from "../../../../src/video/analyze";
import { saveVideoAnalysisBundle } from "../../../../src/video/analysis-store";
import {
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  updateVideoOpsJob,
} from "../../../../src/video/job-store";
import type { VideoObjective, VideoSource } from "../../../../src/video/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    assetId?: string;
    transcriptText?: string;
    ocrText?: string[];
    visualSummary?: string;
    objective?: VideoObjective;
    targetPlatform?: VideoSource;
  } | null;

  if (!body?.assetId) {
    return NextResponse.json({ error: "Missing assetId" }, { status: 400 });
  }

  try {
    const bundle = await analyzeVideoAsset(body.assetId, {
      transcriptText: body.transcriptText,
      ocrText: body.ocrText,
      visualSummary: body.visualSummary,
    });
    saveVideoAnalysisBundle(bundle);
    const existing = findLatestVideoOpsJobForAsset(body.assetId);
    const job = existing
      ? updateVideoOpsJob(existing.id, {
          status: "analyzed",
          objective: body.objective ?? existing.objective,
          targetPlatform: body.targetPlatform ?? existing.targetPlatform,
          contentType: bundle.classification.contentType,
          analysisBundleIds: [bundle.assetId],
        })
      : createVideoOpsJob({
          sourceAssetIds: [body.assetId],
          objective: body.objective ?? "growth",
          targetPlatform: body.targetPlatform ?? "douyin",
          contentType: bundle.classification.contentType,
          status: "analyzed",
        });
    return NextResponse.json({ bundle, job });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to analyze video" },
      { status: 500 }
    );
  }
}
