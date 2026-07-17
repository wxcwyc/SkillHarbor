import { NextResponse } from "next/server";

import { analyzeVideoAsset } from "../../../../src/video/analyze";
import { getStoredVideoAnalysisBundle, saveVideoAnalysisBundle } from "../../../../src/video/analysis-store";
import {
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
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
    const generatedBundle = await analyzeVideoAsset(body.assetId, {
      transcriptText: body.transcriptText,
      ocrText: body.ocrText,
      visualSummary: body.visualSummary,
    });
    const existing = findLatestVideoOpsJobForAsset(body.assetId);
    const preparedJob = existing
      ? updateVideoOpsJob(existing.id, {
          objective: body.objective ?? existing.objective,
          targetPlatform: body.targetPlatform ?? existing.targetPlatform,
          contentType: generatedBundle.classification.contentType,
        })
      : createVideoOpsJob({
          sourceAssetIds: [body.assetId],
          objective: body.objective,
          targetPlatform: body.targetPlatform,
          contentType: generatedBundle.classification.contentType,
        });
    const bundle = saveVideoAnalysisBundle(generatedBundle, { jobId: preparedJob?.id });
    const job = (preparedJob ? getVideoOpsJob(preparedJob.id) : null) ?? preparedJob;

    return NextResponse.json({
      bundle: getStoredVideoAnalysisBundle(bundle.id) ?? bundle,
      job,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to analyze video" },
      { status: 500 }
    );
  }
}
