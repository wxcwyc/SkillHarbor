import React from "react";
import { notFound } from "next/navigation";

import { getVideoOpsJob } from "../../../../src/video/job-store";
import { VideoOpsJobWorkspace } from "../../../../src/ui/clip/video-ops-job-workspace";

export const runtime = "nodejs";

type Props = { params: Promise<{ jobId: string }> };

export default async function VideoOpsJobPage({ params }: Props) {
  const { jobId } = await params;
  const job = getVideoOpsJob(decodeURIComponent(jobId));
  const assetId = job?.sourceAssetIds[0];
  if (!job || !assetId) notFound();

  return (
    <div className="videoops-job-page">
      <VideoOpsJobWorkspace job={job} assetId={assetId} />
    </div>
  );
}
