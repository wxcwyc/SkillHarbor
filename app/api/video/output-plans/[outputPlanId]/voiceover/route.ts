import { NextResponse } from "next/server";

import { queueOutputPlanVoiceovers } from "../../../../../../src/video/voiceover/generation";

export const runtime = "nodejs";

type Context = { params: Promise<{ outputPlanId: string }> };

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export async function POST(request: Request, context: Context) {
  const { outputPlanId } = await context.params;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || !Number.isInteger(body.expectedRevision)) {
    return NextResponse.json({ error: "expectedRevision is required" }, { status: 422 });
  }
  if (body.narrationIds !== undefined && !isStringArray(body.narrationIds)) {
    return NextResponse.json({ error: "narrationIds must be an array of strings" }, { status: 422 });
  }

  try {
    const expectedRevision = body.expectedRevision as number;
    const narrationIds = body?.narrationIds as string[] | undefined;
    const queued = queueOutputPlanVoiceovers({
      outputPlanId,
      expectedRevision,
      narrationIds,
    });
    return NextResponse.json(queued, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Voiceover queue failed";
    if (/not found/i.test(message)) {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    if (/revision conflict/i.test(message)) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
