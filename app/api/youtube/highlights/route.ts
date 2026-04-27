import { NextResponse } from "next/server";

import { generateYoutubeHighlights } from "../../../../src/youtube/api";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as { videoId?: string } | null;
  const videoId = payload?.videoId?.trim();

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  try {
    return NextResponse.json(await generateYoutubeHighlights({ videoId }));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown highlight failure" },
      { status: 500 }
    );
  }
}
