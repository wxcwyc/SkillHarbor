import { NextResponse } from "next/server";

import { listOutputPlans } from "../../../../src/video/output-plan/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const campaignId = url.searchParams.get("campaignId") ?? undefined;
  const jobId = url.searchParams.get("jobId") ?? undefined;
  if (!campaignId && !jobId) return NextResponse.json({ error: "campaignId or jobId is required" }, { status: 400 });
  return NextResponse.json({ outputPlans: listOutputPlans({ campaignId, jobId }) });
}
