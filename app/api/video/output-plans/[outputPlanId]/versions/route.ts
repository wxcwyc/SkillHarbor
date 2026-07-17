import { NextResponse } from "next/server";

import { createOutputPlanVersion, listOutputPlanVersions } from "../../../../../../src/video/output-plan/store";

export const runtime = "nodejs";
type Context = { params: Promise<{ outputPlanId: string }> };

export async function GET(_request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  return NextResponse.json({ versions: listOutputPlanVersions(outputPlanId) });
}

export async function POST(_request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const version = createOutputPlanVersion(outputPlanId);
  return version ? NextResponse.json({ version }, { status: 201 }) : NextResponse.json({ error: "Output plan not found" }, { status: 404 });
}
