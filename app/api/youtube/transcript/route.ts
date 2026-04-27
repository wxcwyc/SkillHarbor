import { NextResponse } from "next/server";

import { getYoutubeTranscript } from "../../../../src/youtube/api";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const videoId = url.searchParams.get("videoId")?.trim();
  const lang = url.searchParams.get("lang")?.trim();

  if (!videoId || !lang) {
    return NextResponse.json({ error: "Missing videoId or lang" }, { status: 400 });
  }

  const transcript = await getYoutubeTranscript(videoId, lang);
  if (!transcript) {
    return NextResponse.json({ error: "Transcript not found" }, { status: 404 });
  }

  return NextResponse.json({ transcript });
}
