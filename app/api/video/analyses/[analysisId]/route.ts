import { NextResponse } from "next/server";

import { getStoredVideoAnalysisBundle } from "../../../../../src/video/analysis-store";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ analysisId: string }> },
) {
  const { analysisId } = await context.params;
  const bundle = getStoredVideoAnalysisBundle(decodeURIComponent(analysisId).trim());

  if (!bundle) {
    return NextResponse.json({ error: "Video analysis not found" }, { status: 404 });
  }

  return NextResponse.json({ bundle });
}
