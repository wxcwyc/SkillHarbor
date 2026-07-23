import { NextResponse } from "next/server";

import { listStoredVideoAnalysisBundles } from "../../../../../src/video/analysis-store";
import { getVideoOpsJob } from "../../../../../src/video/job-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("jobId")?.trim();
  const assetId = searchParams.get("assetId")?.trim();
  if (!jobId || !assetId) {
    return NextResponse.json({ error: "Missing jobId or assetId" }, { status: 400 });
  }

  const job = getVideoOpsJob(jobId);
  if (!job || !job.sourceAssetIds.includes(assetId)) {
    return NextResponse.json({ error: "VideoOps job not found for asset" }, { status: 404 });
  }

  const bundle = job.status === "analyzing"
    ? listStoredVideoAnalysisBundles({ assetId }).find((candidate) =>
        candidate.technicalMetadata.eventPipelineComplete === false &&
        candidate.technicalMetadata.analysisJobId === job.id &&
        candidate.technicalMetadata.analysisRunId === job.analysisRunId
      ) ?? null
    : null;
  return NextResponse.json(
    { job, bundle },
    { headers: { "cache-control": "no-store" } },
  );
}
