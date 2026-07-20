import { NextResponse } from "next/server";

import { deleteOutputPlan, getOutputPlan, updateOutputPlan } from "../../../../../src/video/output-plan/store";
import type { UpdateOutputPlanInput } from "../../../../../src/video/output-plan/types";

export const runtime = "nodejs";

type Context = { params: Promise<{ outputPlanId: string }> };

export async function GET(_request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const outputPlan = getOutputPlan(outputPlanId);
  return outputPlan ? NextResponse.json({ outputPlan }) : NextResponse.json({ error: "Output plan not found" }, { status: 404 });
}

export async function PATCH(request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const expectedRevision = body?.expectedRevision;
  if (!Number.isInteger(expectedRevision)) return NextResponse.json({ error: "expectedRevision is required" }, { status: 400 });
  try {
    const outputPlan = updateOutputPlan(outputPlanId, expectedRevision as number, body as UpdateOutputPlanInput);
    return outputPlan ? NextResponse.json({ outputPlan }) : NextResponse.json({ error: "Output plan not found" }, { status: 404 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Output plan update failed";
    return NextResponse.json({ error: message }, { status: /revision conflict/i.test(message) ? 409 : 422 });
  }
}

export async function DELETE(request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const body = await request.json().catch(() => null) as { expectedRevision?: number } | null;
  if (!Number.isInteger(body?.expectedRevision)) return NextResponse.json({ error: "expectedRevision is required" }, { status: 400 });
  try {
    const outputPlan = deleteOutputPlan(outputPlanId, body!.expectedRevision!);
    return outputPlan ? NextResponse.json({ outputPlan }) : NextResponse.json({ error: "Output plan not found" }, { status: 404 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Output plan delete failed";
    return NextResponse.json({ error: message }, { status: /revision conflict/i.test(message) ? 409 : 422 });
  }
}
