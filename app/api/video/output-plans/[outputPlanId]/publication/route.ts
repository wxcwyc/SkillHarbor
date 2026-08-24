import { NextResponse } from "next/server";

import { getOutputPlan } from "../../../../../../src/video/output-plan/store";
import { generateOutputPlanPublication } from "../../../../../../src/video/output-plan/publication";

export const runtime = "nodejs";

type Context = { params: Promise<{ outputPlanId: string }> };

export async function GET(_: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const plan = getOutputPlan(outputPlanId);
  if (!plan) return NextResponse.json({ error: "Output plan not found" }, { status: 404 });
  return new Response(JSON.stringify({
    outputPlanId: plan.id,
    outputPlanRevision: plan.revision,
    platform: plan.targetPlatform,
    language: plan.activeLanguage ?? plan.timeline.audio.voice?.language ?? "zh-CN",
    ...plan.delivery,
  }, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${plan.id}-publication.json"`,
    },
  });
}

export async function POST(request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const body = await request.json().catch(() => null) as { expectedRevision?: number } | null;
  if (!Number.isInteger(body?.expectedRevision)) {
    return NextResponse.json({ error: "expectedRevision is required" }, { status: 400 });
  }
  try {
    const result = await generateOutputPlanPublication(
      outputPlanId,
      body!.expectedRevision!,
    );
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Publication generation failed";
    const status = /not found/i.test(message) ? 404 : /revision conflict/i.test(message) ? 409 : 422;
    return NextResponse.json({ error: message }, { status });
  }
}
