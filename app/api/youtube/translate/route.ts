import { NextResponse } from "next/server";

import { translateYoutubeSegments } from "../../../../src/youtube/api";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as {
    videoId?: string;
    sourceLang?: string;
    targetLang?: string;
    transcriptVersion?: string;
    segmentIndexes?: number[];
  } | null;

  const videoId = payload?.videoId?.trim();
  const sourceLang = payload?.sourceLang?.trim();
  const targetLang = payload?.targetLang?.trim();
  const transcriptVersion = payload?.transcriptVersion?.trim();
  const segmentIndexes = Array.isArray(payload?.segmentIndexes) ? payload.segmentIndexes : null;

  if (!videoId || !sourceLang || !targetLang || !transcriptVersion || !segmentIndexes) {
    return NextResponse.json({ error: "Missing translation parameters" }, { status: 400 });
  }

  try {
    return NextResponse.json(
      await translateYoutubeSegments({
        videoId,
        sourceLang,
        targetLang,
        transcriptVersion,
        segmentIndexes
      })
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown translation failure" },
      { status: 500 }
    );
  }
}
