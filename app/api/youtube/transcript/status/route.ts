import { NextResponse } from "next/server";

import { getYoutubeTranscriptStatus } from "../../../../../src/youtube/api";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const videoId = url.searchParams.get("videoId")?.trim();

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  return NextResponse.json(await getYoutubeTranscriptStatus(videoId));
}
