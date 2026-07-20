import { NextResponse } from "next/server";

import { duplicateOutputPlan } from "../../../../../../src/video/output-plan/store";

export const runtime = "nodejs";
type Context = { params: Promise<{ outputPlanId: string }> };

export async function POST(_request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const outputPlan = duplicateOutputPlan(outputPlanId);
  return outputPlan ? NextResponse.json({ outputPlan }, { status: 201 }) : NextResponse.json({ error: "Output plan not found" }, { status: 404 });
}
