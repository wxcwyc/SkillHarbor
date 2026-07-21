import { NextResponse } from "next/server";

import { listRenderJobs } from "../../../../src/video/render/store";
import { requestOutputPlanRender } from "../../../../src/video/render/service";
import type { RenderRequest } from "../../../../src/video/render/types";
import { configuredVoiceoverAdapter } from "../../../../src/video/voiceover/service";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jobId = url.searchParams.get("jobId") ?? undefined;
  const outputPlanId = url.searchParams.get("outputPlanId") ?? undefined;
  if (!jobId && !outputPlanId) return NextResponse.json({ error: "jobId or outputPlanId is required" }, { status: 400 });
  return NextResponse.json({ renders: listRenderJobs({ jobId, outputPlanId }) });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Partial<RenderRequest> | null;
  if (!body?.outputPlanId || !Number.isInteger(body.expectedRevision) || !["16:9", "9:16", "1:1"].includes(body.aspectRatio ?? "") || !["burn_in", "sidecar"].includes(body.subtitleMode ?? "")) {
    return NextResponse.json({ error: "outputPlanId, expectedRevision, aspectRatio and subtitleMode are required" }, { status: 400 });
  }
  try {
    const result = requestOutputPlanRender(body as RenderRequest, { voiceoverAdapter: configuredVoiceoverAdapter() });
    return NextResponse.json(result, { status: result.reused && result.job.status === "completed" ? 200 : 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Render request failed";
    const status = /not found/i.test(message) ? 404 : /revision conflict/i.test(message) ? 409 : 422;
    return NextResponse.json({ error: message }, { status });
  }
}
