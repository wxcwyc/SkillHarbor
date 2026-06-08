import { NextResponse } from "next/server";

import { buildVideoEditPlan } from "../../../../src/video/edit-plan";
import type { VideoAnalysisBundle, VideoObjective, VideoSource } from "../../../../src/video/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    bundle?: VideoAnalysisBundle;
    objective?: VideoObjective;
    targetPlatform?: VideoSource;
    keywords?: string;
  } | null;

  if (!body?.bundle || !body.objective || !body.targetPlatform) {
    return NextResponse.json({ error: "Missing bundle, objective, or targetPlatform" }, { status: 400 });
  }

  const plan = buildVideoEditPlan(body.bundle, {
    objective: body.objective,
    targetPlatform: body.targetPlatform,
    keywords: body.keywords,
  });

  return NextResponse.json({ plan });
}
