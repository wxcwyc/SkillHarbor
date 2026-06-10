import { NextResponse } from "next/server";

import { getVideoOpsJob, listVideoOpsJobs } from "../../../../src/video/job-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("jobId")?.trim();
  const assetId = searchParams.get("assetId")?.trim();

  if (jobId) {
    const job = getVideoOpsJob(jobId);
    if (!job) {
      return NextResponse.json({ error: "VideoOps job not found" }, { status: 404 });
    }
    return NextResponse.json({ job });
  }

  return NextResponse.json({ jobs: listVideoOpsJobs({ assetId }) });
}
