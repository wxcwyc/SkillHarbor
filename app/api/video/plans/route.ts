import { NextResponse } from "next/server";

import { getStoredVideoEditPlan, listStoredVideoEditPlans } from "../../../../src/video/plan-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const planId = searchParams.get("planId")?.trim();
  const assetId = searchParams.get("assetId")?.trim();

  if (planId) {
    const plan = getStoredVideoEditPlan(planId);
    if (!plan) {
      return NextResponse.json({ error: "Video edit plan not found" }, { status: 404 });
    }
    return NextResponse.json({ plan });
  }

  return NextResponse.json({ plans: listStoredVideoEditPlans({ assetId }) });
}
