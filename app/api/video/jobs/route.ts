import { NextResponse } from "next/server";

import { getVideoOpsJob, listVideoOpsJobs } from "../../../../src/video/job-store";
import {
  createOrReuseVideoOpsJobForAsset,
  VideoOpsJobError,
} from "../../../../src/video/job-service";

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

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { assetId?: string } | null;
  const assetId = body?.assetId?.trim();

  if (!assetId) {
    return NextResponse.json({ error: "Missing assetId" }, { status: 400 });
  }

  try {
    return NextResponse.json(createOrReuseVideoOpsJobForAsset(assetId));
  } catch (error) {
    if (error instanceof VideoOpsJobError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create video job" },
      { status: 500 },
    );
  }
}
