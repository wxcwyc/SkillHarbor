import { NextResponse } from "next/server";

import { planCampaign } from "../../../../src/video/campaign/planner";
import { listCampaignPlans } from "../../../../src/video/campaign/store";
import { refreshCampaignPlanStaleness } from "../../../../src/video/campaign/staleness";

export const runtime = "nodejs";

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function GET(request: Request) {
  const jobId = string(new URL(request.url).searchParams.get("jobId"));
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  return NextResponse.json({ campaigns: listCampaignPlans({ jobId }).map((campaign) => refreshCampaignPlanStaleness(campaign.id) ?? campaign) });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const jobId = string(body?.jobId);
  const videoPortraitId = string(body?.videoPortraitId);
  const creativeBriefId = string(body?.creativeBriefId);
  if (!jobId || !videoPortraitId || !creativeBriefId) {
    return NextResponse.json({ error: "jobId, videoPortraitId and creativeBriefId are required" }, { status: 400 });
  }
  try {
    const campaign = await planCampaign({ jobId, videoPortraitId, creativeBriefId });
    return NextResponse.json({ campaign }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: "campaign_planning_failed", message: error instanceof Error ? error.message : "Campaign planning failed" }, { status: 409 });
  }
}
