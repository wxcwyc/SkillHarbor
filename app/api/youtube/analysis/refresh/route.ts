import { NextResponse } from "next/server";

import {
  refreshYoutubeAnalysis,
  type YoutubeAnalysisRefreshStage
} from "../../../../../src/youtube/api";

export const runtime = "nodejs";

const SUPPORTED_STAGES = new Set<YoutubeAnalysisRefreshStage>([
  "transcript",
  "summary",
  "translation",
  "highlights",
  "all"
]);

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as {
    videoId?: string;
    stage?: string;
  } | null;
  const videoId = payload?.videoId?.trim();
  const stage = payload?.stage?.trim() as YoutubeAnalysisRefreshStage | undefined;

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  if (!stage || !SUPPORTED_STAGES.has(stage)) {
    return NextResponse.json({ error: "Unsupported refresh stage" }, { status: 400 });
  }

  try {
    return NextResponse.json(await refreshYoutubeAnalysis({ videoId, stage }));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown YouTube refresh failure" },
      { status: 500 }
    );
  }
}
