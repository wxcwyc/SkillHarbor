import { NextResponse } from "next/server";

import { getMaterializedSegment } from "../../../../../../src/video/materialization/store";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ segmentId: string }> },
) {
  const { segmentId } = await params;
  const segment = await getMaterializedSegment(segmentId);
  if (!segment || segment.status !== "ready") {
    return NextResponse.json({ error: "materialized_segment_not_found" }, { status: 404 });
  }
  return NextResponse.json({
    segment: {
      id: segment.id,
      sourceAssetId: segment.sourceAssetId,
      sourceStartMs: segment.sourceStartMs,
      sourceEndMs: segment.sourceEndMs,
      durationMs: segment.durationMs ?? segment.sourceEndMs - segment.sourceStartMs,
      playbackUrl: `/api/video/materialized-segments/${encodeURIComponent(segment.id)}`,
      thumbnailUrl: `/api/video/slice-thumbnail?segmentId=${encodeURIComponent(segment.id)}`,
    },
  });
}
