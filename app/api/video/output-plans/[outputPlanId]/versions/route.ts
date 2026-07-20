import { NextResponse } from "next/server";

import { createOutputPlanVersion, listOutputPlanVersions } from "../../../../../../src/video/output-plan/store";

export const runtime = "nodejs";
type Context = { params: Promise<{ outputPlanId: string }> };

export async function GET(_request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  return NextResponse.json({ versions: listOutputPlanVersions(outputPlanId) });
}

export async function POST(request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const body = await request.json().catch(() => ({})) as { expectedRevision?: number };
  if (!Number.isInteger(body.expectedRevision)) return NextResponse.json({ error: "expectedRevision is required" }, { status: 400 });
  try {
    const version = createOutputPlanVersion(outputPlanId, body.expectedRevision);
    return version ? NextResponse.json({ version }, { status: 201 }) : NextResponse.json({ error: "Output plan not found" }, { status: 404 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Output plan version failed";
    return NextResponse.json({ error: message }, { status: /revision conflict/i.test(message) ? 409 : 422 });
  }
}
