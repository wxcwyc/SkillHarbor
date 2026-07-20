import { NextResponse } from "next/server";
import { listVideoAuditEvents } from "../../../../src/video/audit/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jobId = url.searchParams.get("jobId") ?? undefined;
  const assetId = url.searchParams.get("assetId") ?? undefined;
  const renderId = url.searchParams.get("renderId") ?? undefined;
  if (!jobId && !assetId && !renderId) return NextResponse.json({ error: "jobId, assetId or renderId is required" }, { status: 400 });
  return NextResponse.json({ events: listVideoAuditEvents({ jobId, assetId, renderId }) });
}
