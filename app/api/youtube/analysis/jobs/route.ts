import { NextResponse } from "next/server";

import {
  createYoutubeAnalysisJob,
  getYoutubeAnalysisJob
} from "../../../../../src/youtube/jobs";
import type { YoutubeAnalysisRefreshStage } from "../../../../../src/youtube/api";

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

  return NextResponse.json(createYoutubeAnalysisJob({ videoId, stage }), { status: 202 });
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const id = requestUrl.searchParams.get("id")?.trim();

  if (!id) {
    return NextResponse.json({ error: "Missing job id" }, { status: 400 });
  }

  const job = getYoutubeAnalysisJob(id);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json(job);
}
