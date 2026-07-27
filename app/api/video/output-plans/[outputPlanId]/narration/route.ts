import { NextResponse } from "next/server";

import { rewriteOutputPlanNarration } from "../../../../../../src/video/output-plan/narration-rewrite";

export const runtime = "nodejs";

type Context = { params: Promise<{ outputPlanId: string }> };

export async function POST(request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const body = await request.json().catch(() => null) as { expectedRevision?: number } | null;
  if (!Number.isInteger(body?.expectedRevision)) {
    return NextResponse.json({ error: "expectedRevision is required" }, { status: 400 });
  }
  try {
    const result = await rewriteOutputPlanNarration(outputPlanId, body!.expectedRevision!);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Narration rewrite failed";
    const status = /not found/i.test(message) ? 404 : /revision conflict/i.test(message) ? 409 : 422;
    return NextResponse.json({ error: message }, { status });
  }
}
