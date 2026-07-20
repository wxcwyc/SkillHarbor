import { NextResponse } from "next/server";

import { restoreOutputPlanVersion } from "../../../../../../../../src/video/output-plan/store";

export const runtime = "nodejs";
type Context = { params: Promise<{ outputPlanId: string; versionId: string }> };

export async function POST(request: Request, context: Context) {
  const { outputPlanId, versionId } = await context.params;
  const body = await request.json().catch(() => null) as { expectedRevision?: number } | null;
  if (!Number.isInteger(body?.expectedRevision)) return NextResponse.json({ error: "expectedRevision is required" }, { status: 400 });
  try {
    const outputPlan = restoreOutputPlanVersion(outputPlanId, versionId, body!.expectedRevision!);
    return outputPlan ? NextResponse.json({ outputPlan }) : NextResponse.json({ error: "Output plan version not found" }, { status: 404 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Output plan restore failed";
    return NextResponse.json({ error: message }, { status: /revision conflict/i.test(message) ? 409 : 422 });
  }
}
