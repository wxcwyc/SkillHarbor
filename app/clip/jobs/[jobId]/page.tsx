import React from "react";
import { notFound } from "next/navigation";

import { getVideoAsset } from "../../../../src/video/asset-store";
import { getStoredVideoAnalysisBundle } from "../../../../src/video/analysis-store";
import { getVideoOpsJob } from "../../../../src/video/job-store";
import { VideoOpsJobWorkspace } from "../../../../src/ui/clip/video-ops-job-workspace";

export const runtime = "nodejs";

type Props = {
  params: Promise<{ jobId: string }>;
};

export default async function ClipJobPage({ params }: Props) {
  const { jobId } = await params;
  const job = getVideoOpsJob(jobId);

  if (!job) {
    notFound();
  }

  const sourceAssets = job.sourceAssetIds.map((assetId) => {
    const asset = getVideoAsset(assetId);
    if (!asset) {
      return null;
    }

    const { storagePath: _storagePath, ...safeAsset } = asset;
    return safeAsset;
  });

  if (sourceAssets.some((asset) => asset === null)) {
    notFound();
  }

  const initialAnalysisIds = job.analysisBundleIds.reduce<Record<string, string>>((result, analysisId) => {
    const bundle = getStoredVideoAnalysisBundle(analysisId);
    if (bundle) result[bundle.assetId] = bundle.id;
    return result;
  }, {});

  return (
    <VideoOpsJobWorkspace
      initialJob={job}
      initialSourceAssets={sourceAssets.filter((asset) => asset !== null)}
      initialAnalysisIds={initialAnalysisIds}
    />
  );
}
