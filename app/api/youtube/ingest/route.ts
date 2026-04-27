import { NextResponse } from "next/server";

import { ingestYoutubeUrl } from "../../../../src/youtube/api";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as { url?: string } | null;
  const url = payload?.url?.trim();

  if (!url) {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  try {
    return NextResponse.json(await ingestYoutubeUrl(url));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown YouTube ingest failure";
    return NextResponse.json(
      { error: message },
      { status: /invalid youtube url/i.test(message) ? 400 : 500 }
    );
  }
}
