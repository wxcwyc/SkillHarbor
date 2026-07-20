import { NextResponse } from "next/server";

import {
  attachSourceAssetToVideoOpsJob,
  VideoOpsJobError,
} from "../../../../../../src/video/job-service";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ jobId: string }>;
};

export async function POST(request: Request, { params }: RouteContext) {
  const body = (await request.json().catch(() => null)) as { assetId?: string } | null;
  const assetId = body?.assetId?.trim();

  if (!assetId) {
    return NextResponse.json({ error: "Missing assetId" }, { status: 400 });
  }

  const { jobId } = await params;
  try {
    return NextResponse.json(attachSourceAssetToVideoOpsJob(jobId, assetId));
  } catch (error) {
    if (error instanceof VideoOpsJobError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to attach source asset" },
      { status: 500 },
    );
  }
}
